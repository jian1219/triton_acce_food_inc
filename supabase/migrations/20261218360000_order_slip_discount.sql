-- Real slips write discounts on the TOTAL line, like "680 (65) 615": total 680, less 65 (senior
-- citizen / PWD discount), 615 paid. Each slip now has a 'discount'; the change check uses the
-- amount after the discount.

create or replace function private.order_slip_schema()
returns jsonb
language sql immutable set search_path to ''
as $$
  select '{
    "type": "object",
    "additionalProperties": false,
    "required": ["photo_note", "slips"],
    "properties": {
      "photo_note": {"type": "string"},
      "slips": {
        "type": "array",
        "items": {
          "type": "object",
          "additionalProperties": false,
          "required": ["slip_no", "table_no", "order_type", "items", "written_total", "discount", "cash_received", "change_given", "legibility", "note"],
          "properties": {
            "slip_no": {"type": "string"},
            "table_no": {"type": "string"},
            "order_type": {"type": "string", "enum": ["dine_in", "take_out", "unknown"]},
            "items": {
              "type": "array",
              "items": {
                "type": "object",
                "additionalProperties": false,
                "required": ["name", "qty", "amount"],
                "properties": {
                  "name": {"type": "string"},
                  "qty": {"type": "number"},
                  "amount": {"type": "number"}
                }
              }
            },
            "written_total": {"anyOf": [{"type": "number"}, {"type": "null"}]},
            "discount": {"anyOf": [{"type": "number"}, {"type": "null"}]},
            "cash_received": {"anyOf": [{"type": "number"}, {"type": "null"}]},
            "change_given": {"anyOf": [{"type": "number"}, {"type": "null"}]},
            "legibility": {"type": "string", "enum": ["clear", "partly_unclear", "unreadable"]},
            "note": {"type": "string"}
          }
        }
      }
    }
  }'::jsonb;
$$;

create or replace function private.order_slip_prompt()
returns text
language sql immutable set search_path to ''
as $p$
  select $t$You read photos of paper order slips (OS) from Tuna Republik restaurants in the Philippines. A photo can show one slip or several; return one entry per slip you can see, in reading order. If the photo shows no order slip, return an empty slips list and say what the photo shows in photo_note.

A slip has a printed header with the branch name, then "No." followed by a printed or stamped order slip number (for example "Butuan 094655" means slip_no "094655"; keep the digits only, with leading zeros). If the header is folded or hidden, leave slip_no empty. Near it are handwritten "#" (table number), "Dine in" and "Take out" boxes; a number or check in one of them tells the order type.

The printed menu lines are: PANGA; BELLY / POMPANO; KINILAW; TINOLA / POMPANO / SINIGANG; BAGAYBAY / ADOBO; SISIG / NUGGETS; DYNAMITE; SASHIMI / PAKSIW; TUNA PANCIT; BICOL EXPRESS; CRISPY BUNTOT; TUNA MUSHROOM STEAK; SWEET & SOUR TUNA; TUNA WITH BROCCOLI / KEBAB; TUNA-TO-GO SISIG / BAGAYBAY; TUNA-TO-GO DYNAMITE / NUGGETS; TUNA-TO-GO BICOL EXPRESS; TUNA-TO-GO MUSHROOM / SWEET & SOUR; RICE; COKE / SPRITE; ROYAL; M WATER; OTHERS. Staff write the quantity in the column left of the item and the peso amount (the line total) on the right. Only lines with handwriting were ordered; skip blank lines. A small tick on a line is a served mark, not an order.

For each ordered line give the printed name (if one choice of a "/" line is circled or underlined, give only that choice; otherwise the whole printed name), the quantity (1 when only an amount is written; "160 x 2" means quantity 2, amount 320) and the amount in pesos. Ignore crossed-out numbers. Extra orders written on the OTHERS line or in the margin (for example "T.O 30" for a take-out charge) are separate items with the name as written.

The TOTAL line may read "680 (65) 615": written_total is 680 (before discount), discount is 65 (a senior citizen or PWD discount, often marked "SC"), and 615 is what was paid. With no discount, written_total is the number on the TOTAL line and discount is null. Give the handwritten numbers, not your own sums. A margin note like "650 / 35" or "500 - 80" is the cash received and the change given. Use null for anything not written. Put the number of persons and seniors (for example "3/1" or "SC-2") in note.

Read what is written; never invent or correct numbers. When a digit or word is hard to read, give your best reading, set legibility to partly_unclear (or unreadable when you cannot read the slip at all) and explain in note which part is unsure. Keep notes short and in plain English; leave them empty when everything is clear.$t$;
$p$;

create or replace function private.order_slip_enrich(p_slips jsonb)
returns jsonb
language plpgsql immutable set search_path to ''
as $$
declare
  v_out jsonb := '[]'::jsonb;
  v_slip jsonb;
  v_sum numeric;
  v_written numeric;
  v_discount numeric;
  v_due numeric;
  v_cash numeric;
  v_change numeric;
  v_issues text[];
begin
  for v_slip in select value from jsonb_array_elements(coalesce(p_slips, '[]'::jsonb)) loop
    select coalesce(sum(nullif(i.value ->> 'amount', '')::numeric), 0) into v_sum
    from jsonb_array_elements(coalesce(v_slip -> 'items', '[]'::jsonb)) as i;
    v_written := nullif(v_slip ->> 'written_total', '')::numeric;
    v_discount := coalesce(nullif(v_slip ->> 'discount', '')::numeric, 0);
    v_due := coalesce(v_written, v_sum) - v_discount;
    v_cash := nullif(v_slip ->> 'cash_received', '')::numeric;
    v_change := nullif(v_slip ->> 'change_given', '')::numeric;
    v_issues := '{}';
    if coalesce(btrim(v_slip ->> 'slip_no'), '') = '' then v_issues := array_append(v_issues, 'no_slip_no'); end if;
    if jsonb_array_length(coalesce(v_slip -> 'items', '[]'::jsonb)) = 0 then v_issues := array_append(v_issues, 'no_items'); end if;
    if v_written is null then
      v_issues := array_append(v_issues, 'no_total');
    elsif abs(v_written - v_sum) >= 0.01 then
      v_issues := array_append(v_issues, 'total_mismatch');
    end if;
    if v_cash is not null and v_change is not null and v_due > 0 and abs(v_cash - v_due - v_change) >= 0.01 then
      v_issues := array_append(v_issues, 'change_mismatch');
    end if;
    if coalesce(v_slip ->> 'legibility', 'clear') <> 'clear' then v_issues := array_append(v_issues, 'unclear'); end if;
    v_out := v_out || jsonb_build_array(v_slip || jsonb_build_object('computed_total', v_sum, 'amount_due', v_due, 'issues', to_jsonb(v_issues)));
  end loop;
  return v_out;
end;
$$;

drop function if exists public.office_list_order_slip_readings(uuid, uuid, date);
create function public.office_list_order_slip_readings(p_session_token uuid, p_branch_id uuid, p_slip_date date)
returns table(
  photo_id uuid, uploaded_at timestamptz, slip_index integer, slip_no text, table_no text, order_type text,
  items jsonb, written_total numeric, computed_total numeric, discount numeric, amount_due numeric,
  cash_received numeric, change_given numeric, legibility text, note text, issues text[],
  duplicate_date date, duplicate_at timestamptz
)
language plpgsql stable security definer set search_path to ''
as $$
begin
  perform private.assert_office_session(p_session_token);
  return query
  select l.photo_id, l.uploaded_at, l.slip_index,
    nullif(btrim(l.slip ->> 'slip_no'), ''), nullif(btrim(l.slip ->> 'table_no'), ''), l.slip ->> 'order_type',
    coalesce(l.slip -> 'items', '[]'::jsonb), l.written_total, l.computed_total,
    nullif(l.slip ->> 'discount', '')::numeric, nullif(l.slip ->> 'amount_due', '')::numeric,
    nullif(l.slip ->> 'cash_received', '')::numeric, nullif(l.slip ->> 'change_given', '')::numeric,
    l.slip ->> 'legibility', nullif(btrim(l.slip ->> 'note'), ''), l.issues, l.duplicate_date, l.duplicate_at
  from private.order_slip_lines(p_branch_id, p_slip_date) as l;
end;
$$;
revoke all on function public.office_list_order_slip_readings(uuid, uuid, date) from public;
grant execute on function public.office_list_order_slip_readings(uuid, uuid, date) to authenticated;

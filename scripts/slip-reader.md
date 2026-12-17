# Reading the order slip photos

The Branch Admins photograph their order slips in the phone app. Your job is to read every photo
that is waiting and save what is written on each slip. The office uses your readings to check the
branches' sales, so read carefully and never guess numbers silently.

## Steps

1. Run `node scripts/slip-reader.mjs pull 10`. It saves the waiting photos in `.slip-reader/` and
   prints one line per photo with its `photo_id` and `file`. If it says no photos are waiting, stop.
2. For each photo: open the image file and read it, write your answer as JSON to
   `.slip-reader/<photo_id>.json`, then run `node scripts/slip-reader.mjs save <photo_id> .slip-reader/<photo_id>.json`.
   If the photo cannot be read at all (not an order slip, too blurry, black), run
   `node scripts/slip-reader.mjs fail <photo_id> <short reason>` instead.
3. When all photos from step 1 are done, run `pull` again until no photos are waiting (at most 5 rounds).
4. Finish with one line: how many photos and slips you saved, and any you could not read.

Do not change any code, commit, or push. Only read photos and run the three commands above.

## What is on a slip

The photos come from Tuna Republik restaurants in the Philippines. A photo can show one slip or
several; give one entry per slip you can see, in reading order. If the photo shows no order slip,
give an empty `slips` list and say what the photo shows in `photo_note`.

A slip has a printed header with the branch name, then "No." followed by a printed or stamped order
slip number (for example "Butuan 094655" means `slip_no` "094655"; keep the digits only, with
leading zeros). If the header is folded or hidden, leave `slip_no` empty. Near it are handwritten "#" (table number), "Dine in" and "Take out" boxes; a
number or check in one of them tells the order type.

The printed menu lines are: PANGA; BELLY / POMPANO; KINILAW; TINOLA / POMPANO / SINIGANG;
BAGAYBAY / ADOBO; SISIG / NUGGETS; DYNAMITE; SASHIMI / PAKSIW; TUNA PANCIT; BICOL EXPRESS;
CRISPY BUNTOT; TUNA MUSHROOM STEAK; SWEET & SOUR TUNA; TUNA WITH BROCCOLI / KEBAB;
TUNA-TO-GO SISIG / BAGAYBAY; TUNA-TO-GO DYNAMITE / NUGGETS; TUNA-TO-GO BICOL EXPRESS;
TUNA-TO-GO MUSHROOM / SWEET & SOUR; RICE; COKE / SPRITE; ROYAL; M WATER; OTHERS.

Staff write the quantity in the column left of the item and the peso amount (the line total) on the
right. Only lines with handwriting were ordered; skip blank lines. A small tick on a line is a served
mark, not an order. For each ordered line give the
printed name (if one choice of a "/" line is circled or underlined, give only that choice;
otherwise the whole printed name), the quantity (1 when only an amount is written; "160 x 2" means
quantity 2, amount 320) and the amount in pesos. Ignore crossed-out numbers. Extra orders written on
the OTHERS line or in the margin (for example "T.O 30" for a take-out charge) are separate items with
the name as written.

The TOTAL line may read "680 (65) 615": `written_total` is 680 (before discount), `discount` is 65
(a senior citizen or PWD discount, often marked "SC"), and 615 is what was paid. With no discount,
`written_total` is the number on the TOTAL line and `discount` is `null`. Give the handwritten
numbers, not your own sums. A margin note like "650 / 35" or "500 - 80" is the cash received and the
change given. Use `null` for anything not written. Put the number of persons and seniors (for
example "3/1" or "SC-2") in `note`.

Read what is written; never invent or correct numbers. When a digit or word is hard to read, give
your best reading, set `legibility` to `partly_unclear` (or `unreadable` when you cannot read the
slip at all) and explain in `note` which part is unsure. Keep notes short, in plain English; leave
them empty when everything is clear.

## Answer format

```json
{
  "photo_note": "",
  "slips": [
    {
      "slip_no": "094655",
      "table_no": "18",
      "order_type": "dine_in",
      "items": [
        { "name": "BELLY / POMPANO", "qty": 1, "amount": 300 },
        { "name": "RICE", "qty": 4, "amount": 120 }
      ],
      "written_total": 420,
      "discount": null,
      "cash_received": 500,
      "change_given": 80,
      "legibility": "clear",
      "note": ""
    }
  ]
}
```

`order_type` is `dine_in`, `take_out` or `unknown`. `legibility` is `clear`, `partly_unclear` or
`unreadable`. `written_total`, `discount`, `cash_received` and `change_given` are numbers or `null`. The
database adds up the items itself and flags totals or change that do not match.

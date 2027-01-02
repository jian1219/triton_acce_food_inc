import { useCallback, useEffect, useMemo, useState } from 'react'
import { BookOpen, ChefHat, CircleSlash, Pencil, Plus, Search, Trash2, UtensilsCrossed, X } from 'lucide-react'
import { Alert, Badge, Button, Card, EmptyState, Field, Input, Modal, cx, inputClass } from '../../components/ui'
import { menuApi, pesoAmount, qty } from '../../lib/menuApi'

const emptyForm = () => ({ id: '', name: '', category: '', price: '', isActive: true, ingredients: [] })

function IngredientPicker({ stockItems, chosenIds, onPick }) {
  const [query, setQuery] = useState('')
  const matches = useMemo(() => {
    const term = query.trim().toLowerCase()
    if (!term) return []
    return stockItems
      .filter((item) => !chosenIds.has(item.stock_inventory_id))
      .filter((item) => `${item.item_description} ${item.stock_no}`.toLowerCase().includes(term))
      .slice(0, 8)
  }, [query, stockItems, chosenIds])

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-3 size-4 text-slate-400" />
      <input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search stock to add (e.g. tuna, rice, coke)…"
        className={cx(inputClass, 'pl-9')}
        aria-label="Search stock items"
      />
      {matches.length > 0 && (
        <ul className="mt-1 max-h-64 overflow-y-auto rounded-xl bg-white p-1 shadow-lg ring-1 ring-slate-200">
          {matches.map((item) => (
            <li key={item.stock_inventory_id}>
              <button type="button" onClick={() => { onPick(item); setQuery('') }}
                className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-amber-50">
                <span className="min-w-0">
                  <span className="block truncate font-medium text-slate-900">{item.item_description}</span>
                  <span className="text-xs text-slate-500">{item.stock_no}</span>
                </span>
                <Badge>{item.unit}</Badge>
              </button>
            </li>
          ))}
        </ul>
      )}
      {query.trim() && matches.length === 0 && (
        <p className="mt-1 text-xs text-slate-500">No stock item matches “{query}”. Stock items come from TAFI Stock Inventory.</p>
      )}
    </div>
  )
}

function MenuItemModal({ open, item, categories, stockItems, token, onClose, onSaved }) {
  const [form, setForm] = useState(emptyForm)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setError('')
    setForm(item ? {
      id: item.menu_item_id, name: item.name, category: item.category, price: String(item.price), isActive: item.is_active,
      ingredients: item.ingredients.map((line) => ({ ...line, quantity: String(line.quantity) })),
    } : emptyForm())
  }, [open, item])

  const chosenIds = useMemo(() => new Set(form.ingredients.map((line) => line.stock_inventory_id)), [form.ingredients])
  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }))
  const setLine = (id, quantity) => setForm((f) => ({
    ...f, ingredients: f.ingredients.map((line) => (line.stock_inventory_id === id ? { ...line, quantity } : line)),
  }))

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    if (form.ingredients.some((line) => !(Number(line.quantity) > 0))) return setError('Every ingredient needs a quantity above zero.')
    setBusy(true)
    try {
      await menuApi.saveMenuItem(token, form)
      onSaved(`${form.name.trim()} saved.`)
      onClose()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      width="max-w-2xl"
      title={item ? `Edit ${item.name}` : 'Add menu item'}
      description="The recipe is what one serving uses, in each stock item's unit."
      footer={<>
        <Button tone="ghost" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="menu-item-form" loading={busy}>{item ? 'Save changes' : 'Add to menu'}</Button>
      </>}
    >
      <form id="menu-item-form" onSubmit={submit} className="space-y-5">
        <Alert>{error}</Alert>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label="Menu item name" htmlFor="menu-name"><Input id="menu-name" required value={form.name} onChange={set('name')} placeholder="e.g. Tuna Sisig" /></Field>
          </div>
          <Field label="Category" htmlFor="menu-category" hint="Pick one or type a new category.">
            <Input id="menu-category" list="menu-categories" value={form.category} onChange={set('category')} placeholder="e.g. Rice Meals" />
            <datalist id="menu-categories">{categories.map((name) => <option key={name} value={name} />)}</datalist>
          </Field>
          <Field label="Price (₱)" htmlFor="menu-price">
            <Input id="menu-price" type="number" min="0" step="0.01" inputMode="decimal" required value={form.price} onChange={set('price')} placeholder="0.00" />
          </Field>
        </div>

        <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl bg-slate-50 px-4 py-3 ring-1 ring-slate-200">
          <span>
            <span className="block text-sm font-medium text-slate-900">Available on the menu</span>
            <span className="text-xs text-slate-500">Turned off items stop showing in the branches' daily sales.</span>
          </span>
          <input type="checkbox" checked={form.isActive} onChange={(event) => setForm((f) => ({ ...f, isActive: event.target.checked }))} className="size-5 accent-amber-500" />
        </label>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="flex items-center gap-2 text-sm font-semibold text-slate-900"><ChefHat className="size-4 text-amber-600" /> Recipe · per serving</p>
            <span className="text-xs text-slate-500">{form.ingredients.length} ingredient{form.ingredients.length === 1 ? '' : 's'}</span>
          </div>
          <IngredientPicker
            stockItems={stockItems}
            chosenIds={chosenIds}
            onPick={(stock) => setForm((f) => ({ ...f, ingredients: [...f.ingredients, { ...stock, quantity: '' }] }))}
          />
          {form.ingredients.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500">
              No ingredients yet. Search above and add each stock item one serving uses.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
              {form.ingredients.map((line) => (
                <li key={line.stock_inventory_id} className="flex items-center gap-3 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900">{line.item_description}</p>
                    <p className="text-xs text-slate-500">{line.stock_no}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number" min="0" step="any" inputMode="decimal" required
                      value={line.quantity}
                      onChange={(event) => setLine(line.stock_inventory_id, event.target.value)}
                      className={cx(inputClass, 'w-24 py-1.5 text-right')}
                      aria-label={`Quantity of ${line.item_description} per serving`}
                      placeholder="0"
                    />
                    <span className="w-16 truncate text-xs text-slate-500">{line.unit}</span>
                    <button type="button" onClick={() => setForm((f) => ({ ...f, ingredients: f.ingredients.filter((other) => other.stock_inventory_id !== line.stock_inventory_id) }))}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label={`Remove ${line.item_description}`}>
                      <X className="size-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-slate-500">Example: a serving of Tuna Sisig uses 0.15 kg of tuna and 1 cup of rice. Use the same unit as the stock item.</p>
        </div>
      </form>
    </Modal>
  )
}

export default function TafiMenuRecipes({ sessionToken }) {
  const [items, setItems] = useState([])
  const [stockItems, setStockItems] = useState([])
  const [status, setStatus] = useState({ loading: true, error: '', notice: '' })
  const [modal, setModal] = useState(null)
  const [category, setCategory] = useState('All')
  const [search, setSearch] = useState('')

  const load = useCallback(async () => {
    try {
      const [menu, stock] = await Promise.all([menuApi.listMenuItems(sessionToken), menuApi.listRecipeStockItems(sessionToken)])
      setItems(menu)
      setStockItems(stock)
      setStatus((s) => ({ ...s, loading: false, error: '' }))
    } catch (error) {
      setStatus((s) => ({ ...s, loading: false, error: error.message }))
    }
  }, [sessionToken])

  useEffect(() => { load() }, [load])

  const categories = useMemo(() => [...new Set(items.map((item) => item.category))].sort(), [items])
  const visible = items.filter((item) => (category === 'All' || item.category === category)
    && (!search.trim() || `${item.name} ${item.ingredients.map((line) => line.item_description).join(' ')}`.toLowerCase().includes(search.trim().toLowerCase())))
  const grouped = visible.reduce((groups, item) => {
    ;(groups[item.category] ??= []).push(item)
    return groups
  }, {})
  const stats = {
    total: items.length,
    active: items.filter((item) => item.is_active).length,
    noRecipe: items.filter((item) => item.is_active && item.ingredients.length === 0).length,
  }

  const remove = async (item) => {
    if (!window.confirm(`Delete ${item.name} from the menu?`)) return
    try {
      await menuApi.deleteMenuItem(sessionToken, item.menu_item_id)
      setStatus((s) => ({ ...s, notice: `${item.name} deleted.`, error: '' }))
      load()
    } catch (error) {
      setStatus((s) => ({ ...s, error: error.message, notice: '' }))
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-amber-600">All branches</p>
          <p className="text-2xl font-semibold tracking-tight text-slate-900">Menu &amp; Recipes</p>
          <p className="text-sm text-slate-500">Set the menu and what each serving uses. Branches record their daily sales from this menu.</p>
        </div>
        <Button data-write icon={Plus} onClick={() => setModal({ item: null })}>Add menu item</Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { icon: UtensilsCrossed, label: 'Menu items', value: stats.total, tone: 'bg-slate-900 text-amber-400' },
          { icon: BookOpen, label: 'On the menu now', value: stats.active, tone: 'bg-emerald-50 text-emerald-600' },
          { icon: CircleSlash, label: 'Active items without a recipe', value: stats.noRecipe, tone: stats.noRecipe ? 'bg-amber-50 text-amber-600' : 'bg-slate-100 text-slate-500' },
        ].map(({ icon: Icon, label, value, tone }) => (
          <Card key={label} className="flex items-center gap-4 p-4">
            <span className={cx('grid size-11 place-items-center rounded-xl', tone)}><Icon className="size-5" /></span>
            <div>
              <p className="text-xs font-medium text-slate-500">{label}</p>
              <p className="text-xl font-semibold tabular-nums text-slate-900">{value}</p>
            </div>
          </Card>
        ))}
      </div>

      <Card className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a menu item or ingredient…" className={cx(inputClass, 'py-2 pl-9')} aria-label="Find a menu item" />
        </div>
        <div className="flex gap-2 overflow-x-auto [scrollbar-width:none]">
          {['All', ...categories].map((name) => (
            <button key={name} type="button" onClick={() => setCategory(name)}
              className={cx('shrink-0 rounded-full px-4 py-1.5 text-xs font-semibold ring-1 transition',
                category === name ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50')}>
              {name}
            </button>
          ))}
        </div>
      </Card>

      <Alert>{status.error}</Alert>
      <Alert tone="green">{status.notice}</Alert>

      {status.loading ? <p className="text-sm text-slate-500">Loading the menu…</p> : items.length === 0 ? (
        <Card>
          <EmptyState icon={ChefHat} title="No menu items yet">
            Add your first menu item and its recipe. Branches will then see it in their daily sales.
          </EmptyState>
          <div data-write className="flex justify-center pb-8"><Button icon={Plus} onClick={() => setModal({ item: null })}>Add menu item</Button></div>
        </Card>
      ) : visible.length === 0 ? (
        <Card><EmptyState icon={Search} title="Nothing matches your search" /></Card>
      ) : (
        Object.entries(grouped).map(([groupName, groupItems]) => (
          <section key={groupName} className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">{groupName} · {groupItems.length}</p>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {groupItems.map((item) => (
                <Card key={item.menu_item_id} className={cx('flex flex-col p-4', !item.is_active && 'opacity-60')}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900" title={item.name}>{item.name}</p>
                      <p className="text-sm font-medium text-amber-700">{pesoAmount(item.price)}</p>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <Button data-write tone="ghost" className="px-2" icon={Pencil} aria-label={`Edit ${item.name}`} onClick={() => setModal({ item })} />
                      {Number(item.times_sold) === 0 && (
                        <Button data-write tone="ghost" className="px-2 text-rose-600 hover:bg-rose-50" icon={Trash2} aria-label={`Delete ${item.name}`} onClick={() => remove(item)} />
                      )}
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {!item.is_active && <Badge>Off the menu</Badge>}
                    {item.ingredients.length === 0 ? <Badge tone="amber">No recipe yet</Badge> : <Badge tone="blue">{item.ingredients.length} ingredient{item.ingredients.length === 1 ? '' : 's'}</Badge>}
                    {Number(item.times_sold) > 0 && <Badge tone="green">{qty(item.times_sold)} sold</Badge>}
                  </div>
                  {item.ingredients.length > 0 && (
                    <ul className="mt-3 space-y-1.5 border-t border-slate-100 pt-3">
                      {item.ingredients.map((line) => (
                        <li key={line.stock_inventory_id} className="flex items-baseline justify-between gap-3 text-sm">
                          <span className="truncate text-slate-600">{line.item_description}</span>
                          <span className="shrink-0 font-medium tabular-nums text-slate-900">{qty(line.quantity)} {line.unit}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              ))}
            </div>
          </section>
        ))
      )}

      <MenuItemModal
        open={Boolean(modal)}
        item={modal?.item}
        categories={categories}
        stockItems={stockItems}
        token={sessionToken}
        onClose={() => setModal(null)}
        onSaved={(notice) => { setStatus((s) => ({ ...s, notice, error: '' })); load() }}
      />
    </div>
  )
}

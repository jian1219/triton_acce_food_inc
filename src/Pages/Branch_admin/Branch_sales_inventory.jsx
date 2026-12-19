import { useEffect, useMemo, useState } from 'react'
import { useConfirm } from '../../lib/ConfirmationContext'
import { Pencil, Plus, Trash2, X } from 'lucide-react'
import {
  createBranchSalesIngredient,
  deleteBranchSalesIngredient,
  deleteBranchSalesDailyDishSale,
  deleteBranchSalesRecipe,
  listBranchInventory,
  listBranchSalesDailyDishSales,
  listBranchSalesDailyIngredientUsage,
  listBranchSalesIngredients,
  listBranchSalesRecipes,
  saveBranchSalesDailyDishSale,
  saveBranchSalesRecipe,
  updateBranchSalesIngredient
} from '../../lib/supabase'

const getManilaDateKey = () => {
  const dateParts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date())
  const dateValues = Object.fromEntries(dateParts.map(({ type, value }) => [type, value]))
  return `${dateValues.year}-${dateValues.month}-${dateValues.day}`
}

const createEmptyIngredientForm = () => ({
  branchInventoryId: '',
  quantity: ''
})

const createEmptyRecipeForm = () => ({
  name: '',
  value: '',
  selectedIngredientId: '',
  ingredients: []
})

const createEmptySaleForm = () => ({
  recipeId: '',
  salesCount: ''
})

const getInventoryItemLabel = (item) => {
  const stockNo = item.stock_no ? `${item.stock_no} — ` : ''
  return `${stockNo}${item.item_description} (${item.unit_of_measure})`
}

const formatNumber = (value) => Number(value).toLocaleString('en', {
  maximumFractionDigits: 6
})

export default function BranchSalesInventory({ branchAdmin }) {
  const confirm = useConfirm()
  const sessionToken = branchAdmin?.session_token
  const [inventoryItems, setInventoryItems] = useState([])
  const [ingredients, setIngredients] = useState([])
  const [recipes, setRecipes] = useState([])
  const [dailySales, setDailySales] = useState([])
  const [dailyIngredientUsage, setDailyIngredientUsage] = useState([])
  const [isLoading, setIsLoading] = useState(Boolean(sessionToken))
  const [refreshVersion, setRefreshVersion] = useState(0)
  const [isSaving, setIsSaving] = useState(false)
  const [loadError, setLoadError] = useState(() => (
    sessionToken ? '' : 'Branch Admin session is unavailable. Please sign in again.'
  ))
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [ingredientForm, setIngredientForm] = useState(createEmptyIngredientForm)
  const [editingIngredientId, setEditingIngredientId] = useState('')
  const [recipeForm, setRecipeForm] = useState(createEmptyRecipeForm)
  const [editingRecipeId, setEditingRecipeId] = useState('')
  const [saleDate, setSaleDate] = useState(getManilaDateKey)
  const [saleForm, setSaleForm] = useState(createEmptySaleForm)
  const [editingSaleId, setEditingSaleId] = useState('')
  const [activeSection, setActiveSection] = useState('daily-sales')

  useEffect(() => {
    let isCurrent = true

    const load = async () => {
      if (!sessionToken) return

      const [inventoryResult, ingredientsResult, recipesResult, salesResult, usageResult] = await Promise.all([
        listBranchInventory(sessionToken),
        listBranchSalesIngredients(sessionToken),
        listBranchSalesRecipes(sessionToken),
        listBranchSalesDailyDishSales(sessionToken, saleDate),
        listBranchSalesDailyIngredientUsage(sessionToken, saleDate)
      ])
      if (!isCurrent) return

      const errors = [
        inventoryResult.error,
        ingredientsResult.error,
        recipesResult.error,
        salesResult.error,
        usageResult.error
      ].filter(Boolean)

      setInventoryItems(inventoryResult.data ?? [])
      setIngredients(ingredientsResult.data ?? [])
      setRecipes(recipesResult.data ?? [])
      setDailySales(salesResult.data ?? [])
      setDailyIngredientUsage(usageResult.data ?? [])
      setIsLoading(false)
      setLoadError(errors.map((error) => error.message).join(' '))
    }

    load()
    return () => {
      isCurrent = false
    }
  }, [refreshVersion, saleDate, sessionToken])

  const availableInventoryItems = useMemo(() => (
    inventoryItems.filter((item) => (
      !ingredients.some((ingredient) => (
        ingredient.branch_inventory_id === item.branch_inventory_id
        && ingredient.ingredient_id !== editingIngredientId
      ))
    ))
  ), [editingIngredientId, ingredients, inventoryItems])

  const availableRecipeIngredients = useMemo(() => (
    ingredients.filter((ingredient) => (
      !recipeForm.ingredients.some((item) => item.ingredient_id === ingredient.ingredient_id)
    ))
  ), [ingredients, recipeForm.ingredients])

  const handleIngredientSubmit = async (event) => {
    event.preventDefault()
    setActionError('')
    setNotice('')
    const quantity = Number(ingredientForm.quantity)
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setActionError('Ingredient quantity must be a number greater than zero.')
      return
    }

    setIsSaving(true)
    const result = editingIngredientId
      ? await updateBranchSalesIngredient(
        sessionToken,
        editingIngredientId,
        ingredientForm.branchInventoryId,
        quantity
      )
      : await createBranchSalesIngredient(
        sessionToken,
        ingredientForm.branchInventoryId,
        quantity
      )
    setIsSaving(false)

    if (result.error) {
      setActionError(result.error.message)
      return
    }

    setIngredientForm(createEmptyIngredientForm())
    setEditingIngredientId('')
    setNotice(editingIngredientId ? 'Ingredient updated.' : 'Ingredient added.')
    setRefreshVersion((version) => version + 1)
  }

  const handleEditIngredient = (ingredient) => {
    setEditingIngredientId(ingredient.ingredient_id)
    setIngredientForm({
      branchInventoryId: ingredient.branch_inventory_id,
      quantity: String(ingredient.quantity)
    })
    setActionError('')
    setNotice('')
  }

  const handleCancelIngredientEdit = () => {
    setEditingIngredientId('')
    setIngredientForm(createEmptyIngredientForm())
  }

  const handleDeleteIngredient = async (ingredient) => {
    if (!await confirm({
      title: 'Delete this ingredient?',
      message: `Delete the ingredient "${ingredient.item_description}"?`,
      confirmLabel: 'Delete'
    })) return

    setActionError('')
    setNotice('')
    const result = await deleteBranchSalesIngredient(sessionToken, ingredient.ingredient_id)
    if (result.error) {
      setActionError(result.error.message)
      return
    }

    if (editingIngredientId === ingredient.ingredient_id) handleCancelIngredientEdit()
    setNotice('Ingredient deleted.')
    setRefreshVersion((version) => version + 1)
  }

  const handleAddRecipeIngredient = () => {
    const ingredient = ingredients.find(
      (item) => item.ingredient_id === recipeForm.selectedIngredientId
    )
    if (!ingredient) return

    setRecipeForm((current) => ({
      ...current,
      selectedIngredientId: '',
      ingredients: [
        ...current.ingredients,
        {
          ingredient_id: ingredient.ingredient_id,
          item_description: ingredient.item_description,
          stock_no: ingredient.stock_no,
          quantity: ''
        }
      ]
    }))
  }

  const handleRecipeIngredientQuantityChange = (ingredientId, quantity) => {
    setRecipeForm((current) => ({
      ...current,
      ingredients: current.ingredients.map((ingredient) => (
        ingredient.ingredient_id === ingredientId
          ? { ...ingredient, quantity }
          : ingredient
      ))
    }))
  }

  const handleRemoveRecipeIngredient = (ingredientId) => {
    setRecipeForm((current) => ({
      ...current,
      ingredients: current.ingredients.filter(
        (ingredient) => ingredient.ingredient_id !== ingredientId
      )
    }))
  }

  const handleRecipeSubmit = async (event) => {
    event.preventDefault()
    setActionError('')
    setNotice('')
    const value = Number(recipeForm.value)
    if (!Number.isFinite(value) || value <= 0) {
      setActionError('Recipe value must be a number greater than zero.')
      return
    }
    if (!recipeForm.ingredients.length) {
      setActionError('Select at least one ingredient for this recipe.')
      return
    }

    const recipeIngredients = recipeForm.ingredients.map((ingredient) => ({
      ingredient_id: ingredient.ingredient_id,
      quantity: Number(ingredient.quantity)
    }))
    if (recipeIngredients.some((ingredient) => (
      !Number.isFinite(ingredient.quantity) || ingredient.quantity <= 0
    ))) {
      setActionError('Each recipe ingredient quantity must be a number greater than zero.')
      return
    }

    setIsSaving(true)
    const result = await saveBranchSalesRecipe(
      sessionToken,
      editingRecipeId || null,
      recipeForm.name,
      value,
      recipeIngredients
    )
    setIsSaving(false)

    if (result.error) {
      setActionError(result.error.message)
      return
    }

    setRecipeForm(createEmptyRecipeForm())
    setEditingRecipeId('')
    setNotice(editingRecipeId ? 'Recipe updated.' : 'Recipe added.')
    setRefreshVersion((version) => version + 1)
  }

  const handleEditRecipe = (recipe) => {
    setEditingRecipeId(recipe.recipe_id)
    setRecipeForm({
      name: recipe.name,
      value: String(recipe.value),
      selectedIngredientId: '',
      ingredients: (recipe.ingredients ?? []).map((ingredient) => ({
        ...ingredient,
        quantity: String(ingredient.quantity)
      }))
    })
    setActionError('')
    setNotice('')
  }

  const handleCancelRecipeEdit = () => {
    setEditingRecipeId('')
    setRecipeForm(createEmptyRecipeForm())
  }

  const handleDeleteRecipe = async (recipe) => {
    if (!await confirm({
      title: 'Delete this recipe?',
      message: `Delete the recipe "${recipe.name}"?`,
      confirmLabel: 'Delete'
    })) return

    setActionError('')
    setNotice('')
    const result = await deleteBranchSalesRecipe(sessionToken, recipe.recipe_id)
    if (result.error) {
      setActionError(result.error.message)
      return
    }

    if (editingRecipeId === recipe.recipe_id) handleCancelRecipeEdit()
    setNotice('Recipe deleted.')
    setRefreshVersion((version) => version + 1)
  }

  const handleDailySalesSubmit = async (event) => {
    event.preventDefault()
    setActionError('')
    setNotice('')
    const salesCount = Number(saleForm.salesCount)
    if (!Number.isInteger(salesCount) || salesCount < 1) {
      setActionError('Dish sales count must be a whole number greater than zero.')
      return
    }

    setIsSaving(true)
    const result = await saveBranchSalesDailyDishSale(
      sessionToken,
      saleDate,
      saleForm.recipeId,
      salesCount
    )
    setIsSaving(false)

    if (result.error) {
      setActionError(result.error.message)
      return
    }

    setSaleForm(createEmptySaleForm())
    setEditingSaleId('')
    setNotice('Daily dish sales saved. Ingredient usage has been recalculated.')
    setRefreshVersion((version) => version + 1)
  }

  const handleEditDailySale = (sale) => {
    setEditingSaleId(sale.sale_id)
    setSaleForm({
      recipeId: sale.recipe_id,
      salesCount: String(sale.sales_count)
    })
    setActionError('')
    setNotice('')
  }

  const handleCancelDailySaleEdit = () => {
    setEditingSaleId('')
    setSaleForm(createEmptySaleForm())
  }

  const handleDeleteDailySale = async (sale) => {
    if (!await confirm({
      title: 'Delete this sales record?',
      message: `Delete the ${sale.sales_count} sales recorded for "${sale.recipe_name}"?`,
      confirmLabel: 'Delete'
    })) return

    setActionError('')
    setNotice('')
    const result = await deleteBranchSalesDailyDishSale(sessionToken, sale.sale_id)
    if (result.error) {
      setActionError(result.error.message)
      return
    }

    if (editingSaleId === sale.sale_id) handleCancelDailySaleEdit()
    setNotice('Daily dish sales deleted. Ingredient usage has been recalculated.')
    setRefreshVersion((version) => version + 1)
  }

  return (
    <section className="accountant-inventory-section branch-sales-inventory">
      <header className="branch-sales-inventory-heading">
        <h2>Branch Sales Inventory</h2>
        <p>Set ingredient quantities from your main inventory and build recipes from them.</p>
      </header>

      {isLoading && <p className="accountant-inventory-empty" role="status">Loading recipe inventory…</p>}
      {loadError && <p className="accountant-inventory-error" role="alert">{loadError}</p>}
      {actionError && <p className="accountant-inventory-error" role="alert">{actionError}</p>}
      {notice && <p className="accountant-inventory-notice" role="status">{notice}</p>}

      <div className="accountant-inventory-tabs" role="tablist" aria-label="Branch sales inventory sections">
        <button
          type="button"
          id="branch-daily-dish-sales-tab"
          role="tab"
          aria-selected={activeSection === 'daily-sales'}
          aria-controls="branch-daily-dish-sales-panel"
          className={`accountant-inventory-tab${activeSection === 'daily-sales' ? ' active' : ''}`}
          onClick={() => setActiveSection('daily-sales')}
        >
          Daily Dish Sales
        </button>
        <button
          type="button"
          id="branch-sales-ingredients-tab"
          role="tab"
          aria-selected={activeSection === 'ingredients'}
          aria-controls="branch-sales-ingredients-panel"
          className={`accountant-inventory-tab${activeSection === 'ingredients' ? ' active' : ''}`}
          onClick={() => setActiveSection('ingredients')}
        >
          Ingredients
        </button>
        <button
          type="button"
          id="branch-sales-recipes-tab"
          role="tab"
          aria-selected={activeSection === 'recipe'}
          aria-controls="branch-sales-recipes-panel"
          className={`accountant-inventory-tab${activeSection === 'recipe' ? ' active' : ''}`}
          onClick={() => setActiveSection('recipe')}
        >
          Dish / Recipe
        </button>
      </div>

      <section
        className="accountant-inventory-panel branch-sales-inventory-panel"
        id="branch-daily-dish-sales-panel"
        role="tabpanel"
        aria-labelledby="branch-daily-dish-sales-tab"
        hidden={activeSection !== 'daily-sales'}
      >
        <div className="branch-sales-inventory-panel-heading">
          <div>
            <h3 id="branch-daily-dish-sales-title">Daily Dish Sales</h3>
            <p>Enter the total number sold for each dish on the selected date.</p>
          </div>
        </div>

        <label className="branch-sales-inventory-date">
          Sales date
          <input
            type="date"
            value={saleDate}
            onChange={(event) => {
              setSaleDate(event.target.value)
              handleCancelDailySaleEdit()
            }}
            required
          />
        </label>

        <form className="accountant-inventory-form branch-sales-inventory-form fm-theme fm-card" onSubmit={handleDailySalesSubmit}>
          <label>
            Dish
            <select
              value={saleForm.recipeId}
              onChange={(event) => setSaleForm((current) => ({
                ...current,
                recipeId: event.target.value
              }))}
              disabled={!recipes.length || Boolean(editingSaleId)}
              required
            >
              <option value="">Select a dish</option>
              {recipes.map((recipe) => (
                <option key={recipe.recipe_id} value={recipe.recipe_id}>
                  {recipe.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Number sold
            <input
              type="number"
              min="1"
              step="1"
              inputMode="numeric"
              value={saleForm.salesCount}
              onChange={(event) => setSaleForm((current) => ({
                ...current,
                salesCount: event.target.value
              }))}
              placeholder="e.g. 5"
              required
            />
          </label>
          <div className="branch-sales-inventory-form-actions">
            <button
              type="submit"
              className="accountant-inventory-submit"
              disabled={isSaving || isLoading || !sessionToken || !recipes.length}
            >
              <Plus size={16} aria-hidden="true" />
              {isSaving ? 'Saving…' : editingSaleId ? 'Update Sales Count' : 'Save Sales Count'}
            </button>
            {editingSaleId && (
              <button
                type="button"
                className="branch-sales-inventory-secondary-button"
                onClick={handleCancelDailySaleEdit}
                disabled={isSaving}
              >
                <X size={16} aria-hidden="true" />
                Cancel
              </button>
            )}
          </div>
        </form>

        <div className="accountant-inventory-table-wrap">
          <table className="accountant-inventory-table branch-sales-inventory-table">
            <thead>
              <tr>
                <th scope="col">Dish</th>
                <th scope="col">Sold</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {dailySales.map((sale) => (
                <tr key={sale.sale_id}>
                  <td>{sale.recipe_name}</td>
                  <td>{sale.sales_count}</td>
                  <td>
                    <div className="branch-sales-inventory-row-actions">
                      <button
                        type="button"
                        className="branch-sales-inventory-icon-button"
                        aria-label={`Edit ${sale.recipe_name} sales count`}
                        onClick={() => handleEditDailySale(sale)}
                        disabled={isSaving}
                      >
                        <Pencil size={16} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="branch-sales-inventory-icon-button is-danger"
                        aria-label={`Delete ${sale.recipe_name} sales count`}
                        onClick={() => handleDeleteDailySale(sale)}
                        disabled={isSaving}
                      >
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {!isLoading && !dailySales.length && (
                <tr>
                  <td colSpan="3" className="accountant-inventory-empty">
                    No dish sales have been entered for this date.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <div className="branch-sales-inventory-columns">
        <section
          className="accountant-inventory-panel branch-sales-inventory-panel"
          id="branch-sales-ingredients-panel"
          role="tabpanel"
          aria-labelledby="branch-sales-ingredients-tab"
          hidden={activeSection !== 'ingredients'}
        >
          <div className="branch-sales-inventory-panel-heading">
            <div>
              <h3 id="branch-sales-ingredients-title">Ingredients</h3>
              <p>Choose an item from Branch Inventory and record its current amount in grams.</p>
            </div>
          </div>

          <form className="accountant-inventory-form branch-sales-inventory-form fm-theme fm-card" onSubmit={handleIngredientSubmit}>
            <label>
              Main inventory item
              <select
                value={ingredientForm.branchInventoryId}
                onChange={(event) => {
                  setIngredientForm((current) => ({
                    ...current,
                    branchInventoryId: event.target.value
                  }))
                }}
                required
              >
                <option value="">Select an inventory item</option>
                {availableInventoryItems.map((item) => (
                  <option key={item.branch_inventory_id} value={item.branch_inventory_id}>
                    {getInventoryItemLabel(item)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Current amount (grams)
              <input
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                value={ingredientForm.quantity}
                onChange={(event) => setIngredientForm((current) => ({
                  ...current,
                  quantity: event.target.value
                }))}
                placeholder="e.g. 1000"
                required
              />
            </label>
            <div className="branch-sales-inventory-form-actions">
              <button
                type="submit"
                className="accountant-inventory-submit"
                disabled={isSaving || isLoading || !sessionToken || !availableInventoryItems.length}
              >
                <Plus size={16} aria-hidden="true" />
                {isSaving ? 'Saving…' : editingIngredientId ? 'Save Ingredient' : 'Add Ingredient'}
              </button>
              {editingIngredientId && (
                <button
                  type="button"
                  className="branch-sales-inventory-secondary-button"
                  onClick={handleCancelIngredientEdit}
                  disabled={isSaving}
                >
                  <X size={16} aria-hidden="true" />
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div className="accountant-inventory-table-wrap">
            <table className="accountant-inventory-table branch-sales-inventory-table">
              <thead>
                <tr>
                  <th scope="col">Ingredient / stock item</th>
                  <th scope="col">Current stock (g)</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {ingredients.map((ingredient) => (
                  <tr key={ingredient.ingredient_id}>
                    <td>
                      <strong>{ingredient.item_description}</strong>
                      {ingredient.stock_no && <span className="branch-sales-inventory-stock-no">{ingredient.stock_no}</span>}
                    </td>
                    <td>{formatNumber(ingredient.quantity)} g</td>
                    <td>
                      <div className="branch-sales-inventory-row-actions">
                        <button
                          type="button"
                          className="branch-sales-inventory-icon-button"
                          aria-label={`Edit ${ingredient.item_description}`}
                          onClick={() => handleEditIngredient(ingredient)}
                          disabled={isSaving}
                        >
                          <Pencil size={16} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="branch-sales-inventory-icon-button is-danger"
                          aria-label={`Delete ${ingredient.item_description}`}
                          onClick={() => handleDeleteIngredient(ingredient)}
                          disabled={isSaving}
                        >
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!isLoading && !ingredients.length && (
                  <tr>
                    <td colSpan="3" className="accountant-inventory-empty">
                      No ingredients yet. Add one using an item from Branch Inventory.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {!availableInventoryItems.length && !isLoading && (
            <p className="accountant-inventory-empty">Every main inventory item is already set up as an ingredient.</p>
          )}
        </section>

        <section
          className="accountant-inventory-panel branch-sales-inventory-panel"
          id="branch-sales-recipes-panel"
          role="tabpanel"
          aria-labelledby="branch-sales-recipes-tab"
          hidden={activeSection !== 'recipe'}
        >
          <div className="branch-sales-inventory-panel-heading">
            <div>
              <h3 id="branch-sales-recipes-title">Dish / Recipe</h3>
              <p>Set the grams of each ingredient needed to prepare one dish.</p>
            </div>
          </div>

          <form className="accountant-inventory-form branch-sales-inventory-form fm-theme fm-card" onSubmit={handleRecipeSubmit}>
            <label>
              Recipe name
              <input
                type="text"
                value={recipeForm.name}
                onChange={(event) => setRecipeForm((current) => ({
                  ...current,
                  name: event.target.value
                }))}
                placeholder="e.g. Adobo"
                maxLength={120}
                required
              />
            </label>
            <label>
              Recipe value
              <input
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                value={recipeForm.value}
                onChange={(event) => setRecipeForm((current) => ({
                  ...current,
                  value: event.target.value
                }))}
                placeholder="Enter a number"
                required
              />
            </label>
            <div className="branch-sales-inventory-select-row">
              <label>
                Select an ingredient
                <select
                  value={recipeForm.selectedIngredientId}
                  onChange={(event) => setRecipeForm((current) => ({
                    ...current,
                    selectedIngredientId: event.target.value
                  }))}
                  disabled={!availableRecipeIngredients.length}
                >
                  <option value="">Select an ingredient</option>
                  {availableRecipeIngredients.map((ingredient) => (
                    <option key={ingredient.ingredient_id} value={ingredient.ingredient_id}>
                      {ingredient.item_description} — current stock: {formatNumber(ingredient.quantity)} g
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="branch-sales-inventory-secondary-button"
                onClick={handleAddRecipeIngredient}
                disabled={!recipeForm.selectedIngredientId}
              >
                <Plus size={16} aria-hidden="true" />
                Add
              </button>
            </div>

            <div className="branch-sales-inventory-selected">
              <h4>Recipe ingredients</h4>
              {recipeForm.ingredients.map((ingredient) => (
                <div className="branch-sales-inventory-selected-row" key={ingredient.ingredient_id}>
                  <span>{ingredient.item_description}</span>
                  <label>
                    <span className="branch-sales-inventory-visually-hidden">
                      Grams of {ingredient.item_description} per dish
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      inputMode="decimal"
                      value={ingredient.quantity}
                      onChange={(event) => handleRecipeIngredientQuantityChange(
                        ingredient.ingredient_id,
                        event.target.value
                      )}
                      required
                    />
                  </label>
                  <span>g</span>
                  <button
                    type="button"
                    className="branch-sales-inventory-icon-button is-danger"
                    aria-label={`Remove ${ingredient.item_description} from recipe`}
                    onClick={() => handleRemoveRecipeIngredient(ingredient.ingredient_id)}
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                </div>
              ))}
              {!recipeForm.ingredients.length && (
                <p className="accountant-inventory-empty">Add one or more ingredients to this recipe.</p>
              )}
            </div>

            <div className="branch-sales-inventory-form-actions">
              <button
                type="submit"
                className="accountant-inventory-submit"
                disabled={isSaving || isLoading || !sessionToken || !ingredients.length}
              >
                <Plus size={16} aria-hidden="true" />
                {isSaving ? 'Saving…' : editingRecipeId ? 'Save Recipe' : 'Add Recipe'}
              </button>
              {editingRecipeId && (
                <button
                  type="button"
                  className="branch-sales-inventory-secondary-button"
                  onClick={handleCancelRecipeEdit}
                  disabled={isSaving}
                >
                  <X size={16} aria-hidden="true" />
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div className="branch-sales-inventory-recipe-list">
            {recipes.map((recipe) => (
              <article className="branch-sales-inventory-recipe-card" key={recipe.recipe_id}>
                <div className="branch-sales-inventory-recipe-heading">
                  <div>
                    <h4>{recipe.name}</h4>
                    <p>Recipe value: <strong>{recipe.value}</strong></p>
                  </div>
                  <div className="branch-sales-inventory-row-actions">
                    <button
                      type="button"
                      className="branch-sales-inventory-icon-button"
                      aria-label={`Edit ${recipe.name}`}
                      onClick={() => handleEditRecipe(recipe)}
                      disabled={isSaving}
                    >
                      <Pencil size={16} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="branch-sales-inventory-icon-button is-danger"
                      aria-label={`Delete ${recipe.name}`}
                      onClick={() => handleDeleteRecipe(recipe)}
                      disabled={isSaving}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <ul>
                  {(recipe.ingredients ?? []).map((ingredient) => (
                    <li key={ingredient.ingredient_id}>
                      {ingredient.item_description}: {formatNumber(ingredient.quantity)} g per dish
                    </li>
                  ))}
                </ul>
              </article>
            ))}
            {!isLoading && !recipes.length && (
              <p className="accountant-inventory-empty">No recipes have been added yet.</p>
            )}
          </div>
        </section>
      </div>

      <div className="branch-sales-inventory-estimate">
        <section
          className="accountant-inventory-panel branch-sales-inventory-panel"
          aria-labelledby="branch-daily-ingredient-usage-title"
          hidden={activeSection !== 'daily-sales'}
        >
          <div className="branch-sales-inventory-panel-heading">
            <div>
              <h3 id="branch-daily-ingredient-usage-title">Estimated Ingredient Use</h3>
              <p>Totals are calculated from each recipe and the sales entered for {saleDate}.</p>
            </div>
          </div>

          <div className="accountant-inventory-table-wrap">
            <table className="accountant-inventory-table branch-sales-inventory-table">
              <thead>
                <tr>
                  <th scope="col">Ingredient</th>
                  <th scope="col">Current stock (g)</th>
                  <th scope="col">Estimated use (g)</th>
                </tr>
              </thead>
              <tbody>
                {dailyIngredientUsage.map((ingredient) => (
                  <tr key={ingredient.ingredient_id}>
                    <td>
                      <strong>{ingredient.item_description}</strong>
                      {ingredient.stock_no && <span className="branch-sales-inventory-stock-no">{ingredient.stock_no}</span>}
                    </td>
                    <td>{formatNumber(ingredient.stock_quantity_grams)}</td>
                    <td><strong>{formatNumber(ingredient.used_quantity_grams)}</strong></td>
                  </tr>
                ))}
                {!isLoading && !dailyIngredientUsage.length && (
                  <tr>
                    <td colSpan="3" className="accountant-inventory-empty">
                      Add ingredients to see daily usage totals.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="branch-sales-inventory-footnote">
            Example: 5 Adobo sold × 20 g Tuyo per dish = 100 g estimated Tuyo use. This report does not change main inventory.
          </p>
        </section>
      </div>
    </section>
  )
}

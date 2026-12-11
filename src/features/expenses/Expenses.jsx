import { useCallback, useEffect, useState } from 'react'
import { useSelector } from 'react-redux'
import {
  CAlert,
  CBadge,
  CButton,
  CCard,
  CCardBody,
  CCardHeader,
  CCol,
  CForm,
  CFormInput,
  CFormLabel,
  CFormSelect,
  CModal,
  CModalBody,
  CModalFooter,
  CModalHeader,
  CModalTitle,
  CRow,
  CSpinner,
  CTable,
  CTableBody,
  CTableDataCell,
  CTableHead,
  CTableHeaderCell,
  CTableRow,
} from '@coreui/react'
import api, { getApiError } from '../../services/api'

const Expenses = () => {
  const user = useSelector((state) => state.user)
  const isOwner = user?.role === 'ADMIN' || user?.is_staff

  const [expenses, setExpenses] = useState([])
  const [shops, setShops] = useState([])
  const [shopFilter, setShopFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [modalOpen, setModalOpen] = useState(false)
  const [form, setForm] = useState({
    shop: '',
    category: 'SUPPLIES',
    title: '',
    amount: '',
    expense_date: new Date().toISOString().slice(0, 10),
    notes: '',
  })

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const [expRes, shopRes] = await Promise.all([
        api.get('/accounts/expenses/', { params: shopFilter ? { shop: shopFilter } : {} }),
        api.get('/accounts/shops/'),
      ])
      setExpenses(Array.isArray(expRes.data) ? expRes.data : expRes.data.results || [])
      setShops(Array.isArray(shopRes.data) ? shopRes.data : shopRes.data.results || [])
    } catch (err) {
      setError(getApiError(err))
    } finally {
      setLoading(false)
    }
  }, [shopFilter])

  useEffect(() => {
    loadData()
  }, [loadData])

  const handleSave = async (e) => {
    e.preventDefault()
    setError('')
    try {
      await api.post('/accounts/expenses/', {
        ...form,
        shop: form.shop ? Number(form.shop) : null,
      })
      setNotice(`Recorded expense "${form.title}".`)
      setModalOpen(false)
      setForm({
        shop: '',
        category: 'SUPPLIES',
        title: '',
        amount: '',
        expense_date: new Date().toISOString().slice(0, 10),
        notes: '',
      })
      loadData()
    } catch (err) {
      setError(getApiError(err))
    }
  }

  const totalAmount = expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0)

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center mb-4 gap-2">
        <h2 className="mb-0">Shop Expenses</h2>
        <CButton color="primary" onClick={() => setModalOpen(true)}>+ Record Expense</CButton>
      </div>

      {error && <CAlert color="danger" dismissible onClose={() => setError('')}>{error}</CAlert>}
      {notice && <CAlert color="success" dismissible onClose={() => setNotice('')}>{notice}</CAlert>}

      {isOwner && (
        <CCard className="mb-4">
          <CCardBody>
            <CFormSelect style={{ maxWidth: 320 }} value={shopFilter} onChange={(e) => setShopFilter(e.target.value)}>
              <option value="">All Shops</option>
              {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </CFormSelect>
          </CCardBody>
        </CCard>
      )}

      <CCard>
        <CCardHeader className="fw-semibold d-flex justify-content-between">
          <span>Expense Ledger</span>
          <span>Total: KES {totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
        </CCardHeader>
        <CCardBody>
          {loading ? <CSpinner color="primary" /> : (
            <CTable hover responsive align="middle">
              <CTableHead>
                <CTableRow>
                  <CTableHeaderCell>Date</CTableHeaderCell>
                  <CTableHeaderCell>Title</CTableHeaderCell>
                  <CTableHeaderCell>Category</CTableHeaderCell>
                  <CTableHeaderCell>Shop</CTableHeaderCell>
                  <CTableHeaderCell>Recorded By</CTableHeaderCell>
                  <CTableHeaderCell className="text-end">Amount (KES)</CTableHeaderCell>
                </CTableRow>
              </CTableHead>
              <CTableBody>
                {expenses.map((ex) => (
                  <CTableRow key={ex.id}>
                    <CTableDataCell>{ex.expense_date}</CTableDataCell>
                    <CTableDataCell className="fw-semibold">{ex.title}</CTableDataCell>
                    <CTableDataCell><CBadge color="info">{ex.category}</CBadge></CTableDataCell>
                    <CTableDataCell>{ex.shop_name || 'Head Office'}</CTableDataCell>
                    <CTableDataCell>{ex.recorded_by_name}</CTableDataCell>
                    <CTableDataCell className="text-end fw-semibold">{Number(ex.amount).toFixed(2)}</CTableDataCell>
                  </CTableRow>
                ))}
                {!expenses.length && (
                  <CTableRow><CTableDataCell colSpan={6} className="text-center py-4 text-body-secondary">No expenses recorded.</CTableDataCell></CTableRow>
                )}
              </CTableBody>
            </CTable>
          )}
        </CCardBody>
      </CCard>

      <CModal visible={modalOpen} onClose={() => setModalOpen(false)}>
        <CModalHeader><CModalTitle>Record Expense</CModalTitle></CModalHeader>
        <CForm onSubmit={handleSave}>
          <CModalBody>
            <CRow className="g-3">
              {isOwner && (
                <CCol xs={12}>
                  <CFormLabel>Shop</CFormLabel>
                  <CFormSelect value={form.shop} onChange={(e) => setForm({ ...form, shop: e.target.value })}>
                    <option value="">Head Office / General</option>
                    {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </CFormSelect>
                </CCol>
              )}
              <CCol md={6}>
                <CFormLabel>Category</CFormLabel>
                <CFormSelect value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                  <option value="RENT">Rent</option>
                  <option value="UTILITIES">Utilities</option>
                  <option value="SALARIES">Salaries</option>
                  <option value="SUPPLIES">Supplies</option>
                  <option value="MAINTENANCE">Maintenance</option>
                  <option value="OTHER">Other</option>
                </CFormSelect>
              </CCol>
              <CCol md={6}>
                <CFormLabel>Date</CFormLabel>
                <CFormInput type="date" required value={form.expense_date} onChange={(e) => setForm({ ...form, expense_date: e.target.value })} />
              </CCol>
              <CCol md={8}><CFormLabel>Title</CFormLabel><CFormInput required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></CCol>
              <CCol md={4}><CFormLabel>Amount (KES)</CFormLabel><CFormInput type="number" step="0.01" min="0" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></CCol>
              <CCol xs={12}><CFormLabel>Notes</CFormLabel><CFormInput value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></CCol>
            </CRow>
          </CModalBody>
          <CModalFooter>
            <CButton color="secondary" variant="outline" onClick={() => setModalOpen(false)}>Cancel</CButton>
            <CButton color="primary" type="submit">Save Expense</CButton>
          </CModalFooter>
        </CForm>
      </CModal>
    </>
  )
}

export default Expenses

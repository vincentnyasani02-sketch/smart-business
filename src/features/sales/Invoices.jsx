import { useCallback, useEffect, useState } from 'react'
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
import InvoiceModal from '../../shared/InvoiceModal'

const Invoices = () => {
  const [invoices, setInvoices] = useState([])
  const [customers, setCustomers] = useState([])
  const [products, setProducts] = useState([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [selectedInvoice, setSelectedInvoice] = useState(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    customer: '',
    payment_method: 'cash',
    payment_reference: '',
    discount: 0,
    shipping_fee: 0,
    items: [{ product: '', quantity: 1 }],
  })

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [salesRes, custRes, prodRes] = await Promise.all([
        api.get('/sales/', { params: search.trim() ? { search: search.trim() } : {} }),
        api.get('/sales/customers/'),
        api.get('/inventory/products/'),
      ])
      setInvoices(Array.isArray(salesRes.data) ? salesRes.data : salesRes.data.results || [])
      setCustomers(Array.isArray(custRes.data) ? custRes.data : custRes.data.results || [])
      setProducts(Array.isArray(prodRes.data) ? prodRes.data : prodRes.data.results || [])
    } catch (err) {
      setError(getApiError(err))
    } finally {
      setLoading(false)
    }
  }, [search])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  const addItemRow = () => {
    setForm((prev) => ({ ...prev, items: [...prev.items, { product: '', quantity: 1 }] }))
  }

  const updateItemRow = (idx, field, value) => {
    setForm((prev) => ({
      ...prev,
      items: prev.items.map((row, i) => (i === idx ? { ...row, [field]: value } : row)),
    }))
  }

  const handleCreateInvoice = async (e) => {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      const payload = {
        payment_method: form.payment_method,
        payment_reference: form.payment_reference.trim(),
        discount: Number(form.discount || 0).toFixed(2),
        shipping_fee: Number(form.shipping_fee || 0).toFixed(2),
        items: form.items.map((i) => ({ product: Number(i.product), quantity: Number(i.quantity) })),
      }
      if (form.customer) payload.customer = Number(form.customer)
      const { data } = await api.post('/sales/', payload)
      setNotice(`Generated invoice INV-${data.receipt_number}.`)
      setCreateOpen(false)
      setSelectedInvoice(data)
      setForm({
        customer: '',
        payment_method: 'cash',
        payment_reference: '',
        discount: 0,
        shipping_fee: 0,
        items: [{ product: '', quantity: 1 }],
      })
      loadAll()
    } catch (err) {
      setError(getApiError(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center mb-4 gap-2">
        <h2 className="mb-0">Invoices</h2>
        <CButton color="primary" onClick={() => setCreateOpen(true)}>
          + Generate New Invoice
        </CButton>
      </div>

      {error && <CAlert color="danger" dismissible onClose={() => setError('')}>{error}</CAlert>}
      {notice && <CAlert color="success" dismissible onClose={() => setNotice('')}>{notice}</CAlert>}

      <CCard className="mb-4">
        <CCardBody>
          <CFormInput
            placeholder="Search by invoice / receipt # or customer..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ maxWidth: 380 }}
          />
        </CCardBody>
      </CCard>

      <CCard>
        <CCardHeader className="fw-semibold">Tax Invoices</CCardHeader>
        <CCardBody>
          {loading ? (
            <CSpinner color="primary" />
          ) : (
            <CTable hover responsive align="middle">
              <CTableHead>
                <CTableRow>
                  <CTableHeaderCell>Invoice #</CTableHeaderCell>
                  <CTableHeaderCell>Date</CTableHeaderCell>
                  <CTableHeaderCell>Customer</CTableHeaderCell>
                  <CTableHeaderCell>Method</CTableHeaderCell>
                  <CTableHeaderCell>Status</CTableHeaderCell>
                  <CTableHeaderCell>VAT (KES)</CTableHeaderCell>
                  <CTableHeaderCell>Total (KES)</CTableHeaderCell>
                  <CTableHeaderCell className="text-end">Action</CTableHeaderCell>
                </CTableRow>
              </CTableHead>
              <CTableBody>
                {invoices.map((inv) => (
                  <CTableRow key={inv.id}>
                    <CTableDataCell className="fw-semibold">INV-{inv.receipt_number}</CTableDataCell>
                    <CTableDataCell>{new Date(inv.created_at).toLocaleString()}</CTableDataCell>
                    <CTableDataCell>{inv.customer_name || 'Walk-in'}</CTableDataCell>
                    <CTableDataCell className="text-uppercase">{inv.payment_method?.replace('_', ' ')}</CTableDataCell>
                    <CTableDataCell>
                      <CBadge color={inv.status === 'completed' ? 'success' : 'warning'}>
                        {inv.payment_status_label || (inv.status === 'completed' ? 'PAID IN FULL' : 'BALANCE DUE')}
                      </CBadge>
                    </CTableDataCell>
                    <CTableDataCell>{Number(inv.tax_amount ?? 0).toFixed(2)}</CTableDataCell>
                    <CTableDataCell className="fw-semibold">{Number(inv.total).toFixed(2)}</CTableDataCell>
                    <CTableDataCell className="text-end">
                      <CButton size="sm" color="primary" variant="outline" onClick={() => setSelectedInvoice(inv)}>
                        View / Print Invoice
                      </CButton>
                    </CTableDataCell>
                  </CTableRow>
                ))}
                {!invoices.length && (
                  <CTableRow><CTableDataCell colSpan={8} className="text-center py-4 text-body-secondary">No invoices found.</CTableDataCell></CTableRow>
                )}
              </CTableBody>
            </CTable>
          )}
        </CCardBody>
      </CCard>

      <CModal visible={createOpen} onClose={() => setCreateOpen(false)} size="lg">
        <CModalHeader><CModalTitle>Generate New Tax Invoice</CModalTitle></CModalHeader>
        <CForm onSubmit={handleCreateInvoice}>
          <CModalBody className="d-flex flex-column gap-3">
            <CRow className="g-2">
              <CCol md={6}>
                <CFormLabel>Customer</CFormLabel>
                <CFormSelect value={form.customer} onChange={(e) => setForm({ ...form, customer: e.target.value })}>
                  <option value="">Walk-in Customer</option>
                  {customers.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.phone})</option>)}
                </CFormSelect>
              </CCol>
              <CCol md={3}>
                <CFormLabel>Payment Method</CFormLabel>
                <CFormSelect value={form.payment_method} onChange={(e) => setForm({ ...form, payment_method: e.target.value })}>
                  <option value="cash">Cash</option>
                  <option value="card">Card</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="mpesa">M-Pesa (Pending until paid)</option>
                </CFormSelect>
              </CCol>
              <CCol md={3}>
                <CFormLabel>Reference Code</CFormLabel>
                <CFormInput value={form.payment_reference} onChange={(e) => setForm({ ...form, payment_reference: e.target.value })} placeholder="Optional ref" />
              </CCol>
            </CRow>

            <div>
              <CFormLabel>Line Items</CFormLabel>
              {form.items.map((row, idx) => (
                <CRow className="g-2 mb-2" key={idx}>
                  <CCol md={8}>
                    <CFormSelect required value={row.product} onChange={(e) => updateItemRow(idx, 'product', e.target.value)}>
                      <option value="">Select product</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>{p.name} — KES {Number(p.selling_price).toFixed(2)} (Stock: {p.stock_quantity})</option>
                      ))}
                    </CFormSelect>
                  </CCol>
                  <CCol md={4}>
                    <CFormInput type="number" min="1" required value={row.quantity} onChange={(e) => updateItemRow(idx, 'quantity', e.target.value)} />
                  </CCol>
                </CRow>
              ))}
              <CButton size="sm" color="secondary" variant="outline" onClick={addItemRow}>+ Add Item</CButton>
            </div>

            <CRow className="g-2">
              <CCol md={6}>
                <CFormLabel>Discount (KES)</CFormLabel>
                <CFormInput type="number" min="0" step="0.01" value={form.discount} onChange={(e) => setForm({ ...form, discount: e.target.value })} />
              </CCol>
              <CCol md={6}>
                <CFormLabel>Shipping / Delivery Fee (KES)</CFormLabel>
                <CFormInput type="number" min="0" step="0.01" value={form.shipping_fee} onChange={(e) => setForm({ ...form, shipping_fee: e.target.value })} />
              </CCol>
            </CRow>
          </CModalBody>
          <CModalFooter>
            <CButton color="secondary" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</CButton>
            <CButton color="primary" type="submit" disabled={saving}>{saving ? 'Generating...' : 'Generate Invoice'}</CButton>
          </CModalFooter>
        </CForm>
      </CModal>

      <InvoiceModal sale={selectedInvoice} visible={!!selectedInvoice} onClose={() => setSelectedInvoice(null)} />
    </>
  )
}

export default Invoices

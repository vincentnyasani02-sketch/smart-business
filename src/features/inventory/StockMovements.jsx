import { useCallback, useEffect, useState } from 'react'
import { useSelector } from 'react-redux'
import {
  CAlert,
  CBadge,
  CButton,
  CCard,
  CCardBody,
  CCardHeader,
  CForm,
  CFormInput,
  CFormLabel,
  CFormSelect,
  CModal,
  CModalBody,
  CModalFooter,
  CModalHeader,
  CModalTitle,
  CSpinner,
  CTable,
  CTableBody,
  CTableDataCell,
  CTableHead,
  CTableHeaderCell,
  CTableRow,
} from '@coreui/react'
import api, { getApiError } from '../../services/api'
import QrReturnVerifyModal from '../../shared/QrReturnVerifyModal'

const StockMovements = () => {
  const user = useSelector((state) => state.user)
  const isAdmin = user?.role === 'ADMIN' || user?.is_staff
  const canReturn = isAdmin || user?.role === 'MANAGER' || user?.role === 'GOODS_RECEIVER'

  const [movements, setMovements] = useState([])
  const [products, setProducts] = useState([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [adjOpen, setAdjOpen] = useState(false)
  const [qrOpen, setQrOpen] = useState(false)
  const [adjForm, setAdjForm] = useState({ product: '', movement_type: 'adjustment', quantity: 0, note: '' })

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const [movRes, prodRes] = await Promise.all([
        api.get('/inventory/stock-movements/', { params: search ? { search } : {} }),
        api.get('/inventory/products/'),
      ])
      setMovements(Array.isArray(movRes.data) ? movRes.data : movRes.data.results || [])
      setProducts(Array.isArray(prodRes.data) ? prodRes.data : prodRes.data.results || [])
    } catch (err) {
      setError(getApiError(err))
    } finally {
      setLoading(false)
    }
  }, [search])

  useEffect(() => {
    loadData()
  }, [loadData])

  const submitAdjustment = async (e) => {
    e.preventDefault()
    setError('')
    try {
      await api.post(`/inventory/products/${adjForm.product}/adjust-stock/`, {
        movement_type: adjForm.movement_type,
        quantity: Number(adjForm.quantity),
        note: adjForm.note,
      })
      setNotice('Stock adjusted successfully.')
      setAdjOpen(false)
      setAdjForm({ product: '', movement_type: 'adjustment', quantity: 0, note: '' })
      loadData()
    } catch (err) {
      setError(getApiError(err))
    }
  }

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center mb-4 gap-2">
        <h2 className="mb-0">Stock Movements</h2>
        <div className="d-flex gap-2">
          {canReturn && <CButton color="info" variant="outline" onClick={() => setQrOpen(true)}>Scan / Verify Return QR</CButton>}
          {isAdmin && <CButton color="primary" onClick={() => setAdjOpen(true)}>+ Record Adjustment / Return</CButton>}
        </div>
      </div>

      {error && <CAlert color="danger" dismissible onClose={() => setError('')}>{error}</CAlert>}
      {notice && <CAlert color="success" dismissible onClose={() => setNotice('')}>{notice}</CAlert>}

      <CCard className="mb-4">
        <CCardBody>
          <CFormInput
            placeholder="Search by product, SKU, reference, or staff..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ maxWidth: 400 }}
          />
        </CCardBody>
      </CCard>

      <CCard>
        <CCardHeader className="fw-semibold">Historical Stock Ledger</CCardHeader>
        <CCardBody>
          {loading ? <CSpinner color="primary" /> : (
            <CTable small hover responsive align="middle">
              <CTableHead>
                <CTableRow>
                  <CTableHeaderCell>Date</CTableHeaderCell>
                  <CTableHeaderCell>Product</CTableHeaderCell>
                  <CTableHeaderCell>Type</CTableHeaderCell>
                  <CTableHeaderCell>Change</CTableHeaderCell>
                  <CTableHeaderCell>Previous</CTableHeaderCell>
                  <CTableHeaderCell>New</CTableHeaderCell>
                  <CTableHeaderCell>Staff</CTableHeaderCell>
                  <CTableHeaderCell>Reference</CTableHeaderCell>
                </CTableRow>
              </CTableHead>
              <CTableBody>
                {movements.map((m) => (
                  <CTableRow key={m.id}>
                    <CTableDataCell>{new Date(m.created_at).toLocaleString()}</CTableDataCell>
                    <CTableDataCell className="fw-semibold">{m.product_name}</CTableDataCell>
                    <CTableDataCell><CBadge color="info" className="text-uppercase">{m.movement_type}</CBadge></CTableDataCell>
                    <CTableDataCell className={m.quantity >= 0 ? 'text-success fw-semibold' : 'text-danger fw-semibold'}>
                      {m.quantity >= 0 ? `+${m.quantity}` : m.quantity}
                    </CTableDataCell>
                    <CTableDataCell>{m.previous_quantity}</CTableDataCell>
                    <CTableDataCell>{m.new_quantity}</CTableDataCell>
                    <CTableDataCell>{m.username || 'system'}</CTableDataCell>
                    <CTableDataCell>{m.reference || '—'}</CTableDataCell>
                  </CTableRow>
                ))}
                {!movements.length && (
                  <CTableRow><CTableDataCell colSpan={8} className="text-center py-4 text-body-secondary">No stock movements recorded yet.</CTableDataCell></CTableRow>
                )}
              </CTableBody>
            </CTable>
          )}
        </CCardBody>
      </CCard>

      <CModal visible={adjOpen} onClose={() => setAdjOpen(false)}>
        <CModalHeader><CModalTitle>Record Stock Adjustment</CModalTitle></CModalHeader>
        <CForm onSubmit={submitAdjustment}>
          <CModalBody className="d-flex flex-column gap-3">
            <div>
              <CFormLabel>Product</CFormLabel>
              <CFormSelect required value={adjForm.product} onChange={(e) => setAdjForm({ ...adjForm, product: e.target.value })}>
                <option value="">Select product</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.name} (Stock: {p.stock_quantity})</option>)}
              </CFormSelect>
            </div>
            <div>
              <CFormLabel>Movement Type</CFormLabel>
              <CFormSelect value={adjForm.movement_type} onChange={(e) => setAdjForm({ ...adjForm, movement_type: e.target.value })}>
                <option value="adjustment">Adjustment</option>
                <option value="purchase">Purchase / Addition</option>
                <option value="returned">Customer Return</option>
              </CFormSelect>
            </div>
            <div>
              <CFormLabel>Quantity Delta (use negative for deduction)</CFormLabel>
              <CFormInput type="number" required value={adjForm.quantity} onChange={(e) => setAdjForm({ ...adjForm, quantity: e.target.value })} />
            </div>
            <div>
              <CFormLabel>Note</CFormLabel>
              <CFormInput value={adjForm.note} onChange={(e) => setAdjForm({ ...adjForm, note: e.target.value })} />
            </div>
          </CModalBody>
          <CModalFooter>
            <CButton color="secondary" variant="outline" onClick={() => setAdjOpen(false)}>Cancel</CButton>
            <CButton color="primary" type="submit">Apply Adjustment</CButton>
          </CModalFooter>
        </CForm>
      </CModal>

      <QrReturnVerifyModal visible={qrOpen} onClose={() => setQrOpen(false)} onSuccess={loadData} />
    </>
  )
}

export default StockMovements

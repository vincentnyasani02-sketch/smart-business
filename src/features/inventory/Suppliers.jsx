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

const Suppliers = () => {
  const user = useSelector((state) => state.user)
  const isAdmin = user?.role === 'ADMIN' || user?.is_staff
  const canReceive = isAdmin || user?.role === 'MANAGER' || user?.role === 'GOODS_RECEIVER'

  const [suppliers, setSuppliers] = useState([])
  const [purchaseOrders, setPurchaseOrders] = useState([])
  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [supModal, setSupModal] = useState(false)
  const [supForm, setSupForm] = useState({ name: '', phone: '', email: '', address: '' })

  const [poModal, setPoModal] = useState(false)
  const [poForm, setPoForm] = useState({ supplier: '', notes: '', items: [{ product: '', quantity: 10, unit_cost: '' }] })

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [supRes, poRes, prodRes] = await Promise.all([
        api.get('/inventory/suppliers/'),
        api.get('/inventory/purchase-orders/'),
        api.get('/inventory/products/'),
      ])
      setSuppliers(Array.isArray(supRes.data) ? supRes.data : supRes.data.results || [])
      setPurchaseOrders(Array.isArray(poRes.data) ? poRes.data : poRes.data.results || [])
      setProducts(Array.isArray(prodRes.data) ? prodRes.data : prodRes.data.results || [])
    } catch (err) {
      setError(getApiError(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  const saveSupplier = async (e) => {
    e.preventDefault()
    setError('')
    try {
      await api.post('/inventory/suppliers/', supForm)
      setNotice(`Supplier "${supForm.name}" registered.`)
      setSupModal(false)
      setSupForm({ name: '', phone: '', email: '', address: '' })
      loadAll()
    } catch (err) {
      setError(getApiError(err))
    }
  }

  const addPoRow = () => {
    setPoForm((prev) => ({
      ...prev,
      items: [...prev.items, { product: '', quantity: 10, unit_cost: '' }],
    }))
  }

  const updatePoItem = (idx, field, value) => {
    setPoForm((prev) => ({
      ...prev,
      items: prev.items.map((row, i) => (i === idx ? { ...row, [field]: value } : row)),
    }))
  }

  const savePo = async (e) => {
    e.preventDefault()
    setError('')
    try {
      const payload = {
        supplier: Number(poForm.supplier),
        notes: poForm.notes,
        items: poForm.items.map((i) => ({
          product: Number(i.product),
          quantity: Number(i.quantity),
          unit_cost: Number(i.unit_cost),
        })),
      }
      await api.post('/inventory/purchase-orders/', payload)
      setNotice('Purchase order created.')
      setPoModal(false)
      setPoForm({ supplier: '', notes: '', items: [{ product: '', quantity: 10, unit_cost: '' }] })
      loadAll()
    } catch (err) {
      setError(getApiError(err))
    }
  }

  const receivePo = async (po) => {
    setError('')
    try {
      await api.post(`/inventory/purchase-orders/${po.id}/receive/`)
      setNotice(`Delivery for ${po.po_number} received and inventory updated!`)
      loadAll()
    } catch (err) {
      setError(getApiError(err))
    }
  }

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center mb-4 gap-2">
        <h2 className="mb-0">Suppliers &amp; Purchase Orders</h2>
        {isAdmin && (
          <div className="d-flex gap-2">
            <CButton color="primary" variant="outline" onClick={() => setSupModal(true)}>+ Register Supplier</CButton>
            <CButton color="primary" onClick={() => setPoModal(true)}>+ New Purchase Order</CButton>
          </div>
        )}
      </div>

      {error && <CAlert color="danger" dismissible onClose={() => setError('')}>{error}</CAlert>}
      {notice && <CAlert color="success" dismissible onClose={() => setNotice('')}>{notice}</CAlert>}

      {loading ? <CSpinner color="primary" /> : (
        <CRow className="g-4">
          <CCol lg={5}>
            <CCard className="h-100">
              <CCardHeader className="fw-semibold">Registered Suppliers</CCardHeader>
              <CCardBody>
                <CTable small hover responsive>
                  <CTableHead>
                    <CTableRow>
                      <CTableHeaderCell>Name</CTableHeaderCell>
                      <CTableHeaderCell>Phone</CTableHeaderCell>
                      <CTableHeaderCell>Email</CTableHeaderCell>
                    </CTableRow>
                  </CTableHead>
                  <CTableBody>
                    {suppliers.map((s) => (
                      <CTableRow key={s.id}>
                        <CTableDataCell className="fw-semibold">{s.name}</CTableDataCell>
                        <CTableDataCell>{s.phone || '—'}</CTableDataCell>
                        <CTableDataCell>{s.email || '—'}</CTableDataCell>
                      </CTableRow>
                    ))}
                    {!suppliers.length && (
                      <CTableRow><CTableDataCell colSpan={3} className="text-center text-body-secondary">No suppliers registered.</CTableDataCell></CTableRow>
                    )}
                  </CTableBody>
                </CTable>
              </CCardBody>
            </CCard>
          </CCol>

          <CCol lg={7}>
            <CCard className="h-100">
              <CCardHeader className="fw-semibold">Purchase Orders &amp; Deliveries</CCardHeader>
              <CCardBody>
                <CTable small hover responsive align="middle">
                  <CTableHead>
                    <CTableRow>
                      <CTableHeaderCell>PO #</CTableHeaderCell>
                      <CTableHeaderCell>Supplier</CTableHeaderCell>
                      <CTableHeaderCell>Total (KES)</CTableHeaderCell>
                      <CTableHeaderCell>Status</CTableHeaderCell>
                      <CTableHeaderCell className="text-end">Action</CTableHeaderCell>
                    </CTableRow>
                  </CTableHead>
                  <CTableBody>
                    {purchaseOrders.map((po) => (
                      <CTableRow key={po.id}>
                        <CTableDataCell className="fw-semibold">{po.po_number}</CTableDataCell>
                        <CTableDataCell>{po.supplier_name}</CTableDataCell>
                        <CTableDataCell>{Number(po.total_cost).toFixed(2)}</CTableDataCell>
                        <CTableDataCell>
                          <CBadge color={po.status === 'received' ? 'success' : po.status === 'cancelled' ? 'danger' : 'warning'} className="text-uppercase">
                            {po.status}
                          </CBadge>
                        </CTableDataCell>
                        <CTableDataCell className="text-end">
                          {canReceive && po.status !== 'received' && po.status !== 'cancelled' && (
                            <CButton size="sm" color="success" variant="outline" onClick={() => receivePo(po)}>
                              Receive Delivery
                            </CButton>
                          )}
                        </CTableDataCell>
                      </CTableRow>
                    ))}
                    {!purchaseOrders.length && (
                      <CTableRow><CTableDataCell colSpan={5} className="text-center text-body-secondary">No purchase orders yet.</CTableDataCell></CTableRow>
                    )}
                  </CTableBody>
                </CTable>
              </CCardBody>
            </CCard>
          </CCol>
        </CRow>
      )}

      {/* Supplier Modal */}
      <CModal visible={supModal} onClose={() => setSupModal(false)}>
        <CModalHeader><CModalTitle>Register Supplier</CModalTitle></CModalHeader>
        <CForm onSubmit={saveSupplier}>
          <CModalBody className="d-flex flex-column gap-3">
            <div><CFormLabel>Supplier Name</CFormLabel><CFormInput required value={supForm.name} onChange={(e) => setSupForm({ ...supForm, name: e.target.value })} /></div>
            <div><CFormLabel>Phone</CFormLabel><CFormInput value={supForm.phone} onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })} /></div>
            <div><CFormLabel>Email</CFormLabel><CFormInput type="email" value={supForm.email} onChange={(e) => setSupForm({ ...supForm, email: e.target.value })} /></div>
            <div><CFormLabel>Address</CFormLabel><CFormInput value={supForm.address} onChange={(e) => setSupForm({ ...supForm, address: e.target.value })} /></div>
          </CModalBody>
          <CModalFooter>
            <CButton color="secondary" variant="outline" onClick={() => setSupModal(false)}>Cancel</CButton>
            <CButton color="primary" type="submit">Save Supplier</CButton>
          </CModalFooter>
        </CForm>
      </CModal>

      {/* Purchase Order Modal */}
      <CModal visible={poModal} onClose={() => setPoModal(false)} size="lg">
        <CModalHeader><CModalTitle>Create Purchase Order</CModalTitle></CModalHeader>
        <CForm onSubmit={savePo}>
          <CModalBody className="d-flex flex-column gap-3">
            <div>
              <CFormLabel>Supplier</CFormLabel>
              <CFormSelect required value={poForm.supplier} onChange={(e) => setPoForm({ ...poForm, supplier: e.target.value })}>
                <option value="">Select supplier</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </CFormSelect>
            </div>
            {poForm.items.map((row, idx) => (
              <CRow className="g-2" key={idx}>
                <CCol md={6}>
                  <CFormSelect required value={row.product} onChange={(e) => updatePoItem(idx, 'product', e.target.value)}>
                    <option value="">Select product</option>
                    {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
                  </CFormSelect>
                </CCol>
                <CCol md={3}>
                  <CFormInput type="number" min="1" required placeholder="Qty" value={row.quantity} onChange={(e) => updatePoItem(idx, 'quantity', e.target.value)} />
                </CCol>
                <CCol md={3}>
                  <CFormInput type="number" step="0.01" min="0" required placeholder="Unit Cost" value={row.unit_cost} onChange={(e) => updatePoItem(idx, 'unit_cost', e.target.value)} />
                </CCol>
              </CRow>
            ))}
            <div>
              <CButton size="sm" color="secondary" variant="outline" onClick={addPoRow}>+ Add Line Item</CButton>
            </div>
            <div>
              <CFormLabel>Notes</CFormLabel>
              <CFormInput value={poForm.notes} onChange={(e) => setPoForm({ ...poForm, notes: e.target.value })} />
            </div>
          </CModalBody>
          <CModalFooter>
            <CButton color="secondary" variant="outline" onClick={() => setPoModal(false)}>Cancel</CButton>
            <CButton color="primary" type="submit">Create PO</CButton>
          </CModalFooter>
        </CForm>
      </CModal>
    </>
  )
}

export default Suppliers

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

const EMPTY_SHOP = { name: '', code: '', location: '', phone: '', email: '', manager: '' }

const Shops = () => {
  const user = useSelector((state) => state.user)
  const isOwner = user?.role === 'ADMIN' || user?.is_staff

  const [shops, setShops] = useState([])
  const [summaryMap, setSummaryMap] = useState({})
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY_SHOP)

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [shopsRes, dashRes, usersRes] = await Promise.all([
        api.get('/accounts/shops/'),
        api.get('/reports/dashboard/'),
        api.get('/accounts/users/'),
      ])
      setShops(Array.isArray(shopsRes.data) ? shopsRes.data : shopsRes.data.results || [])
      const map = {}
      ;(dashRes.data?.shops_summary || []).forEach((s) => {
        map[s.id] = s
      })
      setSummaryMap(map)
      setUsers(Array.isArray(usersRes.data) ? usersRes.data : usersRes.data.results || [])
    } catch (err) {
      setError(getApiError(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (isOwner) loadAll()
    else setLoading(false)
  }, [isOwner, loadAll])

  if (!isOwner) {
    return <CAlert color="danger">Only the Business Owner can manage multiple shops.</CAlert>
  }

  const openModal = (shop = null) => {
    setEditing(shop)
    setForm(
      shop
        ? {
            name: shop.name,
            code: shop.code,
            location: shop.location || '',
            phone: shop.phone || '',
            email: shop.email || '',
            manager: shop.manager ? String(shop.manager) : '',
          }
        : EMPTY_SHOP,
    )
    setModalOpen(true)
  }

  const handleSave = async (e) => {
    e.preventDefault()
    setError('')
    try {
      const payload = { ...form, manager: form.manager ? Number(form.manager) : null }
      if (editing) {
        await api.put(`/accounts/shops/${editing.id}/`, payload)
        setNotice(`Updated shop "${form.name}".`)
      } else {
        await api.post('/accounts/shops/', payload)
        setNotice(`Created shop "${form.name}".`)
      }
      setModalOpen(false)
      loadAll()
    } catch (err) {
      setError(getApiError(err))
    }
  }

  return (
    <>
      <div className="d-flex justify-content-between align-items-center mb-4">
        <h2 className="mb-0">Shops &amp; Branches</h2>
        <CButton color="primary" onClick={() => openModal()}>+ Add Shop</CButton>
      </div>

      {error && <CAlert color="danger" dismissible onClose={() => setError('')}>{error}</CAlert>}
      {notice && <CAlert color="success" dismissible onClose={() => setNotice('')}>{notice}</CAlert>}

      <CCard>
        <CCardHeader className="fw-semibold">All Business Branches</CCardHeader>
        <CCardBody>
          {loading ? <CSpinner color="primary" /> : (
            <CTable hover responsive align="middle">
              <CTableHead>
                <CTableRow>
                  <CTableHeaderCell>Shop</CTableHeaderCell>
                  <CTableHeaderCell>Location</CTableHeaderCell>
                  <CTableHeaderCell>Manager</CTableHeaderCell>
                  <CTableHeaderCell>Sales</CTableHeaderCell>
                  <CTableHeaderCell>Revenue (KES)</CTableHeaderCell>
                  <CTableHeaderCell>Expenses (KES)</CTableHeaderCell>
                  <CTableHeaderCell>Net (KES)</CTableHeaderCell>
                  <CTableHeaderCell className="text-end">Action</CTableHeaderCell>
                </CTableRow>
              </CTableHead>
              <CTableBody>
                {shops.map((sh) => {
                  const stats = summaryMap[sh.id] || {}
                  return (
                    <CTableRow key={sh.id}>
                      <CTableDataCell>
                        <div className="fw-semibold">{sh.name}</div>
                        <small className="text-body-secondary">{sh.code}</small>
                      </CTableDataCell>
                      <CTableDataCell>{sh.location || '—'}</CTableDataCell>
                      <CTableDataCell><CBadge color="info">{sh.manager_name || 'Unassigned'}</CBadge></CTableDataCell>
                      <CTableDataCell>{stats.sales_count ?? 0}</CTableDataCell>
                      <CTableDataCell>{Number(stats.revenue ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</CTableDataCell>
                      <CTableDataCell>{Number(stats.expenses ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</CTableDataCell>
                      <CTableDataCell className={Number(stats.net ?? 0) >= 0 ? 'text-success fw-semibold' : 'text-danger fw-semibold'}>
                        {Number(stats.net ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </CTableDataCell>
                      <CTableDataCell className="text-end">
                        <CButton size="sm" color="primary" variant="outline" onClick={() => openModal(sh)}>Edit</CButton>
                      </CTableDataCell>
                    </CTableRow>
                  )
                })}
                {!shops.length && (
                  <CTableRow><CTableDataCell colSpan={8} className="text-center py-4 text-body-secondary">No shops created yet. Click "+ Add Shop" to register your branches.</CTableDataCell></CTableRow>
                )}
              </CTableBody>
            </CTable>
          )}
        </CCardBody>
      </CCard>

      <CModal visible={modalOpen} onClose={() => setModalOpen(false)}>
        <CModalHeader><CModalTitle>{editing ? 'Edit Shop' : 'Add Shop'}</CModalTitle></CModalHeader>
        <CForm onSubmit={handleSave}>
          <CModalBody>
            <CRow className="g-3">
              <CCol md={8}><CFormLabel>Shop Name</CFormLabel><CFormInput required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></CCol>
              <CCol md={4}><CFormLabel>Code</CFormLabel><CFormInput required placeholder="SHP-01" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} /></CCol>
              <CCol xs={12}><CFormLabel>Location</CFormLabel><CFormInput value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} /></CCol>
              <CCol md={6}><CFormLabel>Phone</CFormLabel><CFormInput value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></CCol>
              <CCol md={6}><CFormLabel>Email</CFormLabel><CFormInput type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></CCol>
              <CCol xs={12}>
                <CFormLabel>Shop Manager</CFormLabel>
                <CFormSelect value={form.manager} onChange={(e) => setForm({ ...form, manager: e.target.value })}>
                  <option value="">Unassigned</option>
                  {users.map((u) => <option key={u.id} value={u.id}>{u.username} ({u.role})</option>)}
                </CFormSelect>
              </CCol>
            </CRow>
          </CModalBody>
          <CModalFooter>
            <CButton color="secondary" variant="outline" onClick={() => setModalOpen(false)}>Cancel</CButton>
            <CButton color="primary" type="submit">Save Shop</CButton>
          </CModalFooter>
        </CForm>
      </CModal>
    </>
  )
}

export default Shops

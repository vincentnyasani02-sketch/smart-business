import { useEffect, useState } from 'react'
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
  CFormCheck,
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
import PasswordInput from '../../shared/PasswordInput'

const EMPTY_USER = {
  username: '',
  email: '',
  first_name: '',
  last_name: '',
  phone: '',
  role: 'CASHIER',
  shop: '',
  password: '',
  is_active: true,
  two_factor_enabled: true,
}

const Users = () => {
  const currentUser = useSelector((state) => state.user)
  const isAdmin = currentUser?.role === 'ADMIN' || currentUser?.is_staff

  const [users, setUsers] = useState([])
  const [shops, setShops] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY_USER)
  const [deleteTarget, setDeleteTarget] = useState(null)

  const loadUsers = async () => {
    setLoading(true)
    try {
      const [userRes, shopRes] = await Promise.all([
        api.get('/accounts/users/'),
        api.get('/accounts/shops/'),
      ])
      setUsers(Array.isArray(userRes.data) ? userRes.data : userRes.data.results || [])
      setShops(Array.isArray(shopRes.data) ? shopRes.data : shopRes.data.results || [])
    } catch (err) {
      setError(getApiError(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (isAdmin) loadUsers()
    else setLoading(false)
  }, [isAdmin])

  if (!isAdmin) {
    return <CAlert color="danger">Administrator access is required to manage users.</CAlert>
  }

  const openModal = (u = null) => {
    setEditing(u)
    setForm(
      u
        ? {
            username: u.username,
            email: u.email || '',
            first_name: u.first_name || '',
            last_name: u.last_name || '',
            phone: u.phone || '',
            role: u.role || 'CASHIER',
            shop: u.shop ? String(u.shop) : '',
            password: '',
            is_active: u.is_active,
            two_factor_enabled: u.two_factor_enabled !== false,
          }
        : EMPTY_USER,
    )
    setModalOpen(true)
  }

  const handleSave = async (e) => {
    e.preventDefault()
    setError('')
    try {
      const payload = { ...form, shop: form.shop ? Number(form.shop) : null }
      if (editing && !payload.password) delete payload.password
      if (editing) {
        await api.put(`/accounts/users/${editing.id}/`, payload)
        setNotice(`Updated user ${form.username}.`)
      } else {
        await api.post('/accounts/users/', payload)
        setNotice(`Created user ${form.username}.`)
      }
      setModalOpen(false)
      loadUsers()
    } catch (err) {
      setError(getApiError(err))
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    try {
      await api.delete(`/accounts/users/${deleteTarget.id}/`)
      setNotice(`Deleted user ${deleteTarget.username}.`)
      setDeleteTarget(null)
      loadUsers()
    } catch (err) {
      setError(getApiError(err))
      setDeleteTarget(null)
    }
  }

  const handleApprove = async (u) => {
    setError('')
    try {
      await api.post(`/accounts/users/${u.id}/approve/`)
      setNotice(`Verified & approved user "${u.username}".`)
      loadUsers()
    } catch (err) {
      setError(getApiError(err))
    }
  }

  const handleReject = async (u) => {
    setError('')
    try {
      await api.post(`/accounts/users/${u.id}/reject/`)
      setNotice(`Rejected registration for "${u.username}".`)
      loadUsers()
    } catch (err) {
      setError(getApiError(err))
    }
  }

  const pendingUsers = users.filter((u) => u.approval_status === 'PENDING')

  return (
    <>
      <div className="d-flex justify-content-between align-items-center mb-4">
        <h2 className="mb-0">User Management</h2>
        <CButton color="primary" onClick={() => openModal()}>+ Add User</CButton>
      </div>

      {error && <CAlert color="danger" dismissible onClose={() => setError('')}>{error}</CAlert>}
      {notice && <CAlert color="success" dismissible onClose={() => setNotice('')}>{notice}</CAlert>}

      {pendingUsers.length > 0 && (
        <CCard className="mb-4 border-warning">
          <CCardHeader className="fw-semibold text-warning">
            Pending Account Verification Requests ({pendingUsers.length})
          </CCardHeader>
          <CCardBody>
            <CTable small hover responsive align="middle">
              <CTableHead>
                <CTableRow>
                  <CTableHeaderCell>Username</CTableHeaderCell>
                  <CTableHeaderCell>Email</CTableHeaderCell>
                  <CTableHeaderCell>Requested Role</CTableHeaderCell>
                  <CTableHeaderCell className="text-end">Action</CTableHeaderCell>
                </CTableRow>
              </CTableHead>
              <CTableBody>
                {pendingUsers.map((u) => (
                  <CTableRow key={u.id}>
                    <CTableDataCell className="fw-semibold">{u.username}</CTableDataCell>
                    <CTableDataCell>{u.email || '—'}</CTableDataCell>
                    <CTableDataCell><CBadge color="info">{u.role}</CBadge></CTableDataCell>
                    <CTableDataCell className="text-end">
                      <div className="d-inline-flex gap-1">
                        <CButton size="sm" color="success" onClick={() => handleApprove(u)}>Verify &amp; Approve</CButton>
                        <CButton size="sm" color="danger" variant="outline" onClick={() => handleReject(u)}>Reject</CButton>
                      </div>
                    </CTableDataCell>
                  </CTableRow>
                ))}
              </CTableBody>
            </CTable>
          </CCardBody>
        </CCard>
      )}

      <CCard>
        <CCardHeader className="fw-semibold">Staff Accounts</CCardHeader>
        <CCardBody>
          {loading ? <CSpinner color="primary" /> : (
            <CTable hover responsive align="middle">
              <CTableHead>
                <CTableRow>
                  <CTableHeaderCell>Username</CTableHeaderCell>
                  <CTableHeaderCell>Name</CTableHeaderCell>
                  <CTableHeaderCell>Email</CTableHeaderCell>
                  <CTableHeaderCell>Role</CTableHeaderCell>
                  <CTableHeaderCell>Shop</CTableHeaderCell>
                  <CTableHeaderCell>Status</CTableHeaderCell>
                  <CTableHeaderCell className="text-end">Actions</CTableHeaderCell>
                </CTableRow>
              </CTableHead>
              <CTableBody>
                {users.map((u) => (
                  <CTableRow key={u.id}>
                    <CTableDataCell className="fw-semibold">{u.username}</CTableDataCell>
                    <CTableDataCell>{`${u.first_name || ''} ${u.last_name || ''}`.trim() || '—'}</CTableDataCell>
                    <CTableDataCell>{u.email || '—'}</CTableDataCell>
                    <CTableDataCell><CBadge color={u.role === 'ADMIN' ? 'info' : 'secondary'}>{u.role}</CBadge></CTableDataCell>
                    <CTableDataCell>{u.shop_name || 'All / HQ'}</CTableDataCell>
                    <CTableDataCell>
                      <CBadge color={u.approval_status === 'PENDING' ? 'warning' : u.is_active ? 'success' : 'danger'}>
                        {u.approval_status === 'PENDING' ? 'Pending Verification' : u.is_active ? 'Active' : 'Disabled'}
                      </CBadge>
                    </CTableDataCell>
                    <CTableDataCell className="text-end">
                      <div className="d-inline-flex gap-1">
                        <CButton size="sm" color="primary" variant="outline" onClick={() => openModal(u)}>Edit</CButton>
                        {u.id !== currentUser?.id && (
                          <CButton size="sm" color="danger" variant="outline" onClick={() => setDeleteTarget(u)}>Delete</CButton>
                        )}
                      </div>
                    </CTableDataCell>
                  </CTableRow>
                ))}
              </CTableBody>
            </CTable>
          )}
        </CCardBody>
      </CCard>

      <CModal visible={modalOpen} onClose={() => setModalOpen(false)}>
        <CModalHeader><CModalTitle>{editing ? 'Edit User' : 'Add User'}</CModalTitle></CModalHeader>
        <CForm onSubmit={handleSave}>
          <CModalBody>
            <CRow className="g-3">
              <CCol md={6}>
                <CFormLabel>Username</CFormLabel>
                <CFormInput required value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
              </CCol>
              <CCol md={6}>
                <CFormLabel>Role</CFormLabel>
                <CFormSelect value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                  <option value="CASHIER">CASHIER</option>
                  <option value="GOODS_RECEIVER">GOODS RECEIVER</option>
                  <option value="MANAGER">SHOP MANAGER</option>
                  <option value="ADMIN">OWNER / ADMIN</option>
                </CFormSelect>
              </CCol>
              <CCol md={6}>
                <CFormLabel>Assigned Shop</CFormLabel>
                <CFormSelect value={form.shop} onChange={(e) => setForm({ ...form, shop: e.target.value })}>
                  <option value="">All Shops / Head Office</option>
                  {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </CFormSelect>
              </CCol>
              <CCol md={6}>
                <CFormLabel>First Name</CFormLabel>
                <CFormInput value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} />
              </CCol>
              <CCol md={6}>
                <CFormLabel>Last Name</CFormLabel>
                <CFormInput value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} />
              </CCol>
              <CCol md={6}>
                <CFormLabel>Email</CFormLabel>
                <CFormInput type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </CCol>
              <CCol md={6}>
                <CFormLabel>Phone</CFormLabel>
                <CFormInput value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </CCol>
              <CCol xs={12}>
                <CFormLabel>{editing ? 'New Password (leave blank to keep current)' : 'Password'}</CFormLabel>
                <PasswordInput required={!editing} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              </CCol>
              <CCol xs={12}>
                <CFormCheck id="userActive" label="Account Active" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
                <CFormCheck id="twoFactorEnabled" label="Require email verification code at login (2FA)" checked={form.two_factor_enabled} onChange={(e) => setForm({ ...form, two_factor_enabled: e.target.checked })} />
              </CCol>
            </CRow>
          </CModalBody>
          <CModalFooter>
            <CButton color="secondary" variant="outline" onClick={() => setModalOpen(false)}>Cancel</CButton>
            <CButton color="primary" type="submit">Save User</CButton>
          </CModalFooter>
        </CForm>
      </CModal>

      <CModal visible={!!deleteTarget} onClose={() => setDeleteTarget(null)}>
        <CModalHeader><CModalTitle>Delete User</CModalTitle></CModalHeader>
        <CModalBody>Are you sure you want to delete <strong>{deleteTarget?.username}</strong>?</CModalBody>
        <CModalFooter>
          <CButton color="secondary" variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</CButton>
          <CButton color="danger" onClick={handleDelete}>Delete</CButton>
        </CModalFooter>
      </CModal>
    </>
  )
}

export default Users

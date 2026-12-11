import { useEffect, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import {
  CAlert,
  CButton,
  CCard,
  CCardBody,
  CCardHeader,
  CCol,
  CForm,
  CFormInput,
  CFormLabel,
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

const Settings = () => {
  const dispatch = useDispatch()
  const user = useSelector((state) => state.user)
  const isAdmin = user?.role === 'ADMIN' || user?.is_staff

  const [form, setForm] = useState(null)
  const [auditLogs, setAuditLogs] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (!isAdmin) {
      setLoading(false)
      return
    }
    Promise.all([api.get('/accounts/settings/'), api.get('/accounts/audit-logs/')])
      .then(([settingsRes, logsRes]) => {
        setForm(settingsRes.data)
        const logs = Array.isArray(logsRes.data) ? logsRes.data : logsRes.data.results || []
        setAuditLogs(logs.slice(0, 15))
      })
      .catch((err) => setError(getApiError(err)))
      .finally(() => setLoading(false))
  }, [isAdmin])

  if (!isAdmin) {
    return <CAlert color="danger">Administrator access is required to configure system settings.</CAlert>
  }

  const handleSave = async (e) => {
    e.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const { data } = await api.put('/accounts/settings/', form)
      setForm(data)
      dispatch({ type: 'set', storeSettings: data })
      setNotice('Store settings saved.')
    } catch (err) {
      setError(getApiError(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <h2 className="mb-4">System Settings</h2>
      {error && <CAlert color="danger" dismissible onClose={() => setError('')}>{error}</CAlert>}
      {notice && <CAlert color="success" dismissible onClose={() => setNotice('')}>{notice}</CAlert>}

      {loading || !form ? (
        <CSpinner color="primary" />
      ) : (
        <CRow className="g-4">
          <CCol lg={6}>
            <CCard>
              <CCardHeader className="fw-semibold">Business & Receipt Configuration</CCardHeader>
              <CCardBody>
                <CForm onSubmit={handleSave} className="row g-3">
                  <CCol md={6}>
                    <CFormLabel>Business Name</CFormLabel>
                    <CFormInput required value={form.business_name} onChange={(e) => setForm({ ...form, business_name: e.target.value })} />
                  </CCol>
                  <CCol md={6}>
                    <CFormLabel>Tagline</CFormLabel>
                    <CFormInput value={form.tagline} onChange={(e) => setForm({ ...form, tagline: e.target.value })} />
                  </CCol>
                  <CCol md={6}>
                    <CFormLabel>Phone</CFormLabel>
                    <CFormInput value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                  </CCol>
                  <CCol md={6}>
                    <CFormLabel>Email</CFormLabel>
                    <CFormInput type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                  </CCol>
                  <CCol md={6}>
                    <CFormLabel>Address</CFormLabel>
                    <CFormInput value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
                  </CCol>
                  <CCol md={4}>
                    <CFormLabel>KRA PIN</CFormLabel>
                    <CFormInput value={form.kra_pin || ''} onChange={(e) => setForm({ ...form, kra_pin: e.target.value })} />
                  </CCol>
                  <CCol md={4}>
                    <CFormLabel>eTIMS CU Serial</CFormLabel>
                    <CFormInput value={form.etims_cu_serial || ''} onChange={(e) => setForm({ ...form, etims_cu_serial: e.target.value })} />
                  </CCol>
                  <CCol md={4}>
                    <CFormLabel>VAT Rate (%)</CFormLabel>
                    <CFormInput type="number" step="0.01" min="0" value={form.vat_rate ?? 16} onChange={(e) => setForm({ ...form, vat_rate: e.target.value })} />
                  </CCol>
                  <CCol md={4}>
                    <CFormLabel>Currency</CFormLabel>
                    <CFormInput value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} />
                  </CCol>
                  <CCol md={4}>
                    <CFormLabel>Default Low Stock</CFormLabel>
                    <CFormInput type="number" min="1" value={form.low_stock_threshold} onChange={(e) => setForm({ ...form, low_stock_threshold: Number(e.target.value) })} />
                  </CCol>
                  <CCol md={4}>
                    <CFormLabel>Receipt Footer</CFormLabel>
                    <CFormInput value={form.receipt_footer} onChange={(e) => setForm({ ...form, receipt_footer: e.target.value })} />
                  </CCol>
                  <CCol xs={12}>
                    <CFormLabel>Returns &amp; Refund Contact</CFormLabel>
                    <CFormInput value={form.refund_contact || ''} onChange={(e) => setForm({ ...form, refund_contact: e.target.value })} />
                  </CCol>
                  <CCol xs={12}>
                    <CButton color="primary" type="submit" disabled={saving}>
                      {saving ? 'Saving...' : 'Save Settings'}
                    </CButton>
                  </CCol>
                </CForm>
              </CCardBody>
            </CCard>
          </CCol>

          <CCol lg={6}>
            <CCard>
              <CCardHeader className="fw-semibold">Recent Security Audit Log</CCardHeader>
              <CCardBody>
                <CTable small hover responsive>
                  <CTableHead>
                    <CTableRow>
                      <CTableHeaderCell>Time</CTableHeaderCell>
                      <CTableHeaderCell>User</CTableHeaderCell>
                      <CTableHeaderCell>Action</CTableHeaderCell>
                      <CTableHeaderCell>Resource</CTableHeaderCell>
                    </CTableRow>
                  </CTableHead>
                  <CTableBody>
                    {auditLogs.map((log) => (
                      <CTableRow key={log.id}>
                        <CTableDataCell>{new Date(log.created_at).toLocaleString()}</CTableDataCell>
                        <CTableDataCell>{log.username}</CTableDataCell>
                        <CTableDataCell>{log.action}</CTableDataCell>
                        <CTableDataCell>{log.resource || '—'}</CTableDataCell>
                      </CTableRow>
                    ))}
                    {!auditLogs.length && (
                      <CTableRow><CTableDataCell colSpan={4} className="text-center text-body-secondary">No audit entries yet.</CTableDataCell></CTableRow>
                    )}
                  </CTableBody>
                </CTable>
              </CCardBody>
            </CCard>
          </CCol>
        </CRow>
      )}
    </>
  )
}

export default Settings

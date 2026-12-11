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
  CFormTextarea,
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

const Notifications = () => {
  const user = useSelector((state) => state.user)
  const isAdmin = user?.role === 'ADMIN' || user?.is_staff
  const isManagerOrAdmin = isAdmin || user?.role === 'MANAGER'

  const [notifications, setNotifications] = useState([])
  const [employees, setEmployees] = useState([])
  const [shops, setShops] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [waPhone, setWaPhone] = useState('')
  const [waMessage, setWaMessage] = useState('')
  const [emailForm, setEmailForm] = useState({ employee_id: '', shop_id: '', subject: '', message: '' })

  const loadNotifications = useCallback(async () => {
    setLoading(true)
    try {
      const { data } = await api.get('/accounts/notifications/')
      setNotifications(Array.isArray(data) ? data : data.results || [])
      if (isManagerOrAdmin) {
        const [empRes, shopRes] = await Promise.all([
          api.get('/accounts/users/'),
          api.get('/accounts/shops/'),
        ])
        setEmployees(Array.isArray(empRes.data) ? empRes.data : empRes.data.results || [])
        setShops(Array.isArray(shopRes.data) ? shopRes.data : shopRes.data.results || [])
      }
    } catch (err) {
      setError(getApiError(err))
    } finally {
      setLoading(false)
    }
  }, [isManagerOrAdmin])

  useEffect(() => {
    loadNotifications()
  }, [loadNotifications])

  const markRead = async (id) => {
    await api.post(`/accounts/notifications/${id}/mark-read/`)
    loadNotifications()
  }

  const markAllRead = async () => {
    await api.post('/accounts/notifications/mark-all-read/')
    loadNotifications()
  }

  const sendWhatsApp = async (e) => {
    e.preventDefault()
    setError('')
    setNotice('')
    try {
      const { data } = await api.post('/accounts/notifications/send-whatsapp/', {
        phone: waPhone,
        message: waMessage,
      })
      if (data.status === 'sent') setNotice('WhatsApp notification sent!')
      else if (data.status === 'not_configured') {
        setError('WhatsApp Business Cloud API credentials (WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID) are not configured in backend/.env.')
      } else {
        setError('WhatsApp delivery failed.')
      }
    } catch (err) {
      setError(getApiError(err))
    }
  }

  const sendEmployeeEmail = async (e) => {
    e.preventDefault()
    setError('')
    setNotice('')
    try {
      const payload = {
        subject: emailForm.subject,
        message: emailForm.message,
      }
      if (emailForm.employee_id) payload.employee_id = Number(emailForm.employee_id)
      if (emailForm.shop_id) payload.shop_id = Number(emailForm.shop_id)
      const { data } = await api.post('/accounts/notifications/email-employees/', payload)
      setNotice(data.detail || 'Email notification dispatched.')
      setEmailForm({ employee_id: '', shop_id: '', subject: '', message: '' })
      loadNotifications()
    } catch (err) {
      setError(getApiError(err))
    }
  }

  return (
    <>
      <div className="d-flex justify-content-between align-items-center mb-4">
        <h2 className="mb-0">Notifications</h2>
        <CButton color="secondary" variant="outline" onClick={markAllRead}>Mark All Read</CButton>
      </div>

      {error && <CAlert color="warning" dismissible onClose={() => setError('')}>{error}</CAlert>}
      {notice && <CAlert color="success" dismissible onClose={() => setNotice('')}>{notice}</CAlert>}

      <CRow className="g-4">
        <CCol lg={isAdmin ? 8 : 12}>
          <CCard>
            <CCardHeader className="fw-semibold">In-App Alerts</CCardHeader>
            <CCardBody>
              {loading ? <CSpinner color="primary" /> : (
                <CTable hover responsive align="middle">
                  <CTableHead>
                    <CTableRow>
                      <CTableHeaderCell>Category</CTableHeaderCell>
                      <CTableHeaderCell>Alert</CTableHeaderCell>
                      <CTableHeaderCell>Time</CTableHeaderCell>
                      <CTableHeaderCell className="text-end">Action</CTableHeaderCell>
                    </CTableRow>
                  </CTableHead>
                  <CTableBody>
                    {notifications.map((n) => (
                      <CTableRow key={n.id} className={n.is_read ? 'opacity-75' : ''}>
                        <CTableDataCell>
                          <CBadge color={n.category === 'LOW_STOCK' ? 'warning' : n.category === 'PAYMENT_ALERT' ? 'danger' : 'info'}>
                            {n.category}
                          </CBadge>
                        </CTableDataCell>
                        <CTableDataCell>
                          <div className="fw-semibold">{n.title}</div>
                          <div className="small text-body-secondary">{n.message}</div>
                        </CTableDataCell>
                        <CTableDataCell className="small">{new Date(n.created_at).toLocaleString()}</CTableDataCell>
                        <CTableDataCell className="text-end">
                          {!n.is_read && (
                            <CButton size="sm" color="primary" variant="outline" onClick={() => markRead(n.id)}>
                              Mark Read
                            </CButton>
                          )}
                        </CTableDataCell>
                      </CTableRow>
                    ))}
                    {!notifications.length && (
                      <CTableRow><CTableDataCell colSpan={4} className="text-center py-4 text-body-secondary">No notifications.</CTableDataCell></CTableRow>
                    )}
                  </CTableBody>
                </CTable>
              )}
            </CCardBody>
          </CCard>
        </CCol>

        {isManagerOrAdmin && (
          <CCol lg={4} className="d-flex flex-column gap-4">
            <CCard>
              <CCardHeader className="fw-semibold">Dispatch Email to Employees</CCardHeader>
              <CCardBody>
                <CForm onSubmit={sendEmployeeEmail} className="d-flex flex-column gap-3">
                  <div>
                    <CFormLabel>Target Employee</CFormLabel>
                    <CFormSelect value={emailForm.employee_id} onChange={(e) => setEmailForm({ ...emailForm, employee_id: e.target.value })}>
                      <option value="">All Employees</option>
                      {employees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.username} ({emp.role}{emp.email ? ` — ${emp.email}` : ''})
                        </option>
                      ))}
                    </CFormSelect>
                  </div>
                  {isAdmin && !emailForm.employee_id && shops.length > 0 && (
                    <div>
                      <CFormLabel>Filter by Shop (optional)</CFormLabel>
                      <CFormSelect value={emailForm.shop_id} onChange={(e) => setEmailForm({ ...emailForm, shop_id: e.target.value })}>
                        <option value="">All Shops</option>
                        {shops.map((sh) => <option key={sh.id} value={sh.id}>{sh.name}</option>)}
                      </CFormSelect>
                    </div>
                  )}
                  <div>
                    <CFormLabel>Subject</CFormLabel>
                    <CFormInput required placeholder="Shift update / Announcement" value={emailForm.subject} onChange={(e) => setEmailForm({ ...emailForm, subject: e.target.value })} />
                  </div>
                  <div>
                    <CFormLabel>Message</CFormLabel>
                    <CFormTextarea rows={3} required placeholder="Write message to employee(s)..." value={emailForm.message} onChange={(e) => setEmailForm({ ...emailForm, message: e.target.value })} />
                  </div>
                  <CButton color="primary" type="submit">Send Email Notification</CButton>
                </CForm>
              </CCardBody>
            </CCard>

            {isAdmin && (
              <CCard>
                <CCardHeader className="fw-semibold">WhatsApp Business Alert</CCardHeader>
                <CCardBody>
                  <CForm onSubmit={sendWhatsApp} className="d-flex flex-column gap-3">
                    <div>
                      <CFormLabel>Recipient Phone (2547...)</CFormLabel>
                      <CFormInput required placeholder="254712345678" value={waPhone} onChange={(e) => setWaPhone(e.target.value)} />
                    </div>
                    <div>
                      <CFormLabel>Message</CFormLabel>
                      <CFormInput required placeholder="Low stock alert..." value={waMessage} onChange={(e) => setWaMessage(e.target.value)} />
                    </div>
                    <CButton color="success" type="submit">Send WhatsApp Alert</CButton>
                  </CForm>
                </CCardBody>
              </CCard>
            )}
          </CCol>
        )}
      </CRow>
    </>
  )
}

export default Notifications

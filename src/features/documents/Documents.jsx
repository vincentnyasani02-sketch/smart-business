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
import QrReturnVerifyModal from '../../shared/QrReturnVerifyModal'

const EXPIRY_COLOR = {
  expired: 'danger',
  expiring_soon: 'warning',
  valid: 'success',
  no_expiry: 'secondary',
}

const Documents = () => {
  const user = useSelector((state) => state.user)
  const isOwner = user?.role === 'ADMIN' || user?.is_staff

  const [docs, setDocs] = useState([])
  const [shops, setShops] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [modalOpen, setModalOpen] = useState(false)
  const [qrOpen, setQrOpen] = useState(false)
  const [file, setFile] = useState(null)
  const [form, setForm] = useState({
    shop: '',
    doc_type: 'GOODS_RECEIVED',
    title: '',
    reference_number: '',
    issue_date: '',
    expiry_date: '',
    notes: '',
  })

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const [docRes, shopRes] = await Promise.all([
        api.get('/accounts/documents/'),
        api.get('/accounts/shops/'),
      ])
      setDocs(Array.isArray(docRes.data) ? docRes.data : docRes.data.results || [])
      setShops(Array.isArray(shopRes.data) ? shopRes.data : shopRes.data.results || [])
    } catch (err) {
      setError(getApiError(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  const handleUpload = async (e) => {
    e.preventDefault()
    setError('')
    try {
      const formData = new FormData()
      if (form.shop) formData.append('shop', form.shop)
      formData.append('doc_type', form.doc_type)
      formData.append('title', form.title)
      formData.append('reference_number', form.reference_number)
      if (form.issue_date) formData.append('issue_date', form.issue_date)
      if (form.expiry_date) formData.append('expiry_date', form.expiry_date)
      formData.append('notes', form.notes)
      if (file) formData.append('file', file)

      await api.post('/accounts/documents/', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      setNotice(`Uploaded "${form.title}".`)
      setModalOpen(false)
      setFile(null)
      setForm({ shop: '', doc_type: 'GOODS_RECEIVED', title: '', reference_number: '', issue_date: '', expiry_date: '', notes: '' })
      loadData()
    } catch (err) {
      setError(getApiError(err))
    }
  }

  const checkExpiryAlerts = async () => {
    setError('')
    try {
      const { data } = await api.post('/accounts/documents/check-expiry/')
      setNotice(`Expiry check complete: ${data.alerted_count} document alert(s) dispatched to owner.`)
      loadData()
    } catch (err) {
      setError(getApiError(err))
    }
  }

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center mb-4 gap-2">
        <h2 className="mb-0">Formal Documents &amp; Licenses</h2>
        <div className="d-flex gap-2">
          <CButton color="info" variant="outline" onClick={() => setQrOpen(true)}>
            Scan / Upload Return QR
          </CButton>
          <CButton color="warning" variant="outline" onClick={checkExpiryAlerts}>
            Check Expiring Licenses
          </CButton>
          <CButton color="primary" onClick={() => setModalOpen(true)}>+ Upload Document</CButton>
        </div>
      </div>

      {error && <CAlert color="danger" dismissible onClose={() => setError('')}>{error}</CAlert>}
      {notice && <CAlert color="success" dismissible onClose={() => setNotice('')}>{notice}</CAlert>}

      <CCard>
        <CCardHeader className="fw-semibold">Uploaded Records (Goods Received, Licenses, Permits)</CCardHeader>
        <CCardBody>
          {loading ? <CSpinner color="primary" /> : (
            <CTable hover responsive align="middle">
              <CTableHead>
                <CTableRow>
                  <CTableHeaderCell>Document</CTableHeaderCell>
                  <CTableHeaderCell>Type</CTableHeaderCell>
                  <CTableHeaderCell>Shop</CTableHeaderCell>
                  <CTableHeaderCell>Reference</CTableHeaderCell>
                  <CTableHeaderCell>Expiry Date</CTableHeaderCell>
                  <CTableHeaderCell>Status</CTableHeaderCell>
                  <CTableHeaderCell>Uploaded By</CTableHeaderCell>
                  <CTableHeaderCell className="text-end">File</CTableHeaderCell>
                </CTableRow>
              </CTableHead>
              <CTableBody>
                {docs.map((d) => (
                  <CTableRow key={d.id}>
                    <CTableDataCell className="fw-semibold">{d.title}</CTableDataCell>
                    <CTableDataCell><CBadge color="info">{d.doc_type}</CBadge></CTableDataCell>
                    <CTableDataCell>{d.shop_name || 'Head Office'}</CTableDataCell>
                    <CTableDataCell>{d.reference_number || '—'}</CTableDataCell>
                    <CTableDataCell>{d.expiry_date || '—'}</CTableDataCell>
                    <CTableDataCell>
                      <CBadge color={EXPIRY_COLOR[d.expiry_status] || 'secondary'} className="text-uppercase">
                        {d.expiry_status?.replace('_', ' ')}
                      </CBadge>
                    </CTableDataCell>
                    <CTableDataCell>{d.uploaded_by_name}</CTableDataCell>
                    <CTableDataCell className="text-end">
                      {d.file ? (
                        <a href={d.file} target="_blank" rel="noreferrer" className="btn btn-sm btn-outline-primary">
                          Open
                        </a>
                      ) : '—'}
                    </CTableDataCell>
                  </CTableRow>
                ))}
                {!docs.length && (
                  <CTableRow><CTableDataCell colSpan={8} className="text-center py-4 text-body-secondary">No documents uploaded yet.</CTableDataCell></CTableRow>
                )}
              </CTableBody>
            </CTable>
          )}
        </CCardBody>
      </CCard>

      <CModal visible={modalOpen} onClose={() => setModalOpen(false)} size="lg">
        <CModalHeader><CModalTitle>Upload Formal Document</CModalTitle></CModalHeader>
        <CForm onSubmit={handleUpload}>
          <CModalBody>
            <CRow className="g-3">
              {isOwner && (
                <CCol md={6}>
                  <CFormLabel>Shop</CFormLabel>
                  <CFormSelect value={form.shop} onChange={(e) => setForm({ ...form, shop: e.target.value })}>
                    <option value="">Head Office</option>
                    {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </CFormSelect>
                </CCol>
              )}
              <CCol md={6}>
                <CFormLabel>Document Type</CFormLabel>
                <CFormSelect value={form.doc_type} onChange={(e) => setForm({ ...form, doc_type: e.target.value })}>
                  <option value="GOODS_RECEIVED">Goods Received Note</option>
                  <option value="LICENSE">Business License</option>
                  <option value="PERMIT">County / Health Permit</option>
                  <option value="INSURANCE">Insurance Certificate</option>
                  <option value="TAX_CERT">KRA / Tax Compliance</option>
                  <option value="INVOICE">Supplier Invoice</option>
                  <option value="OTHER">Other Formal Document</option>
                </CFormSelect>
              </CCol>
              <CCol md={6}><CFormLabel>Document Title</CFormLabel><CFormInput required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></CCol>
              <CCol md={6}><CFormLabel>Reference Number</CFormLabel><CFormInput value={form.reference_number} onChange={(e) => setForm({ ...form, reference_number: e.target.value })} /></CCol>
              <CCol md={6}><CFormLabel>Issue Date</CFormLabel><CFormInput type="date" value={form.issue_date} onChange={(e) => setForm({ ...form, issue_date: e.target.value })} /></CCol>
              <CCol md={6}><CFormLabel>Expiry Date (if applicable)</CFormLabel><CFormInput type="date" value={form.expiry_date} onChange={(e) => setForm({ ...form, expiry_date: e.target.value })} /></CCol>
              <CCol xs={12}><CFormLabel>Attach File (PDF / Image)</CFormLabel><CFormInput type="file" onChange={(e) => setFile(e.target.files?.[0] || null)} /></CCol>
              <CCol xs={12}><CFormLabel>Notes</CFormLabel><CFormInput value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></CCol>
            </CRow>
          </CModalBody>
          <CModalFooter>
            <CButton color="secondary" variant="outline" onClick={() => setModalOpen(false)}>Cancel</CButton>
            <CButton color="primary" type="submit">Upload Document</CButton>
          </CModalFooter>
        </CForm>
      </CModal>

      <QrReturnVerifyModal visible={qrOpen} onClose={() => setQrOpen(false)} onSuccess={loadData} />
    </>
  )
}

export default Documents

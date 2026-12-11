import { useRef, useState } from 'react'
import {
  CAlert,
  CBadge,
  CButton,
  CCol,
  CFormInput,
  CFormLabel,
  CModal,
  CModalBody,
  CModalFooter,
  CModalHeader,
  CModalTitle,
  CRow,
  CTable,
  CTableBody,
  CTableDataCell,
  CTableHead,
  CTableHeaderCell,
  CTableRow,
} from '@coreui/react'
import api, { getApiError } from '../services/api'

const extractReceiptCode = (rawText) => {
  const cleaned = String(rawText || '').trim()
  if (!cleaned) return ''
  const parts = cleaned.split('/').filter(Boolean)
  return parts[parts.length - 1]
}

const QrReturnVerifyModal = ({ visible, onClose, onSuccess }) => {
  const [codeInput, setCodeInput] = useState('')
  const [verifiedSale, setVerifiedSale] = useState(null)
  const [returnQty, setReturnQty] = useState({})
  const [returnNote, setReturnNote] = useState('Customer return verified via QR')
  const [docFile, setDocFile] = useState(null)
  const [scanning, setScanning] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const videoRef = useRef(null)
  const streamRef = useRef(null)

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    setScanning(false)
  }

  const handleClose = () => {
    stopCamera()
    onClose()
  }

  const verifyCode = async (raw) => {
    const code = extractReceiptCode(raw)
    if (!code) return
    setLoading(true)
    setError('')
    setNotice('')
    setVerifiedSale(null)
    try {
      const { data } = await api.get(`/sales/verify/${encodeURIComponent(code)}/`)
      setVerifiedSale(data)
      setCodeInput(data.receipt_number)
      const initialQty = {}
      ;(data.items || []).forEach((item) => {
        initialQty[item.product] = 0
      })
      setReturnQty(initialQty)
    } catch (err) {
      setError(getApiError(err))
    } finally {
      setLoading(false)
    }
  }

  const startCameraQr = async () => {
    setError('')
    if (!navigator.mediaDevices?.getUserMedia || !('BarcodeDetector' in window)) {
      setError('Camera QR scanning requires a browser supporting BarcodeDetector (Chrome/Edge). You can upload a QR image or enter the receipt number instead.')
      return
    }
    setScanning(true)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play()
      }
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] })
      const loop = async () => {
        if (!streamRef.current || !videoRef.current) return
        try {
          const codes = await detector.detect(videoRef.current)
          if (codes.length > 0) {
            stopCamera()
            verifyCode(codes[0].rawValue)
            return
          }
        } catch {
          // Ignore single frame errors
        }
        requestAnimationFrame(loop)
      }
      requestAnimationFrame(loop)
    } catch {
      stopCamera()
      setError('Unable to access camera.')
    }
  }

  const handleQrImageUpload = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setError('')
    if (!('BarcodeDetector' in window)) {
      setError('Image QR decoding requires Chrome/Edge BarcodeDetector support. Enter the receipt number manually.')
      return
    }
    try {
      const bitmap = await createImageBitmap(file)
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] })
      const codes = await detector.detect(bitmap)
      if (!codes.length) {
        setError('No QR code detected in the uploaded image.')
        return
      }
      verifyCode(codes[0].rawValue)
    } catch {
      setError('Could not decode QR code from image.')
    }
  }

  const processReturn = async () => {
    if (!verifiedSale) return
    const items = Object.entries(returnQty)
      .map(([product, qty]) => ({ product: Number(product), quantity: Number(qty) }))
      .filter((i) => i.quantity > 0)

    if (!items.length) {
      setError('Enter a return quantity (> 0) for at least one item.')
      return
    }

    setLoading(true)
    setError('')
    try {
      const { data } = await api.post(`/sales/${verifiedSale.id}/return-items/`, {
        items,
        note: returnNote,
      })

      if (docFile) {
        const fd = new FormData()
        fd.append('doc_type', 'GOODS_RECEIVED')
        fd.append('title', `Return Verification - ${verifiedSale.receipt_number}`)
        fd.append('reference_number', verifiedSale.receipt_number)
        fd.append('notes', returnNote)
        fd.append('file', docFile)
        await api.post('/accounts/documents/', fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        })
      }

      setNotice(data.detail || 'Return processed and inventory updated.')
      if (onSuccess) onSuccess()
    } catch (err) {
      setError(getApiError(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <CModal visible={visible} onClose={handleClose} size="lg">
      <CModalHeader>
        <CModalTitle>Scan / Upload QR Code to Verify Return Goods</CModalTitle>
      </CModalHeader>
      <CModalBody className="d-flex flex-column gap-3">
        {error && <CAlert color="danger" className="mb-0">{error}</CAlert>}
        {notice && <CAlert color="success" className="mb-0">{notice}</CAlert>}

        <CRow className="g-2 align-items-end">
          <CCol md={5}>
            <CFormLabel>Receipt / QR Code</CFormLabel>
            <CFormInput
              placeholder="Scan or enter ST-..."
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  verifyCode(codeInput)
                }
              }}
            />
          </CCol>
          <CCol md={2}>
            <CButton color="primary" className="w-100" onClick={() => verifyCode(codeInput)} disabled={loading}>
              Verify
            </CButton>
          </CCol>
          <CCol md={2}>
            <CButton color="info" variant="outline" className="w-100" onClick={scanning ? stopCamera : startCameraQr}>
              {scanning ? 'Stop Cam' : 'Scan QR'}
            </CButton>
          </CCol>
          <CCol md={3}>
            <CFormLabel className="small mb-1">Or Upload QR Image</CFormLabel>
            <CFormInput type="file" size="sm" accept="image/*" onChange={handleQrImageUpload} />
          </CCol>
        </CRow>

        {scanning && (
          <div className="text-center">
            <video ref={videoRef} style={{ maxWidth: '100%', maxHeight: 240, borderRadius: 8 }} muted playsInline />
          </div>
        )}

        {verifiedSale && (
          <div className="border rounded p-3">
            <div className="d-flex justify-content-between align-items-center mb-2">
              <div>
                <strong>Receipt: {verifiedSale.receipt_number}</strong>
                <div className="small text-body-secondary">
                  eTIMS: {verifiedSale.etims_control_number} | Customer: {verifiedSale.customer_name} | Cashier: {verifiedSale.cashier}
                </div>
              </div>
              <CBadge color={verifiedSale.valid ? 'success' : 'warning'}>
                {verifiedSale.payment_status_label}
              </CBadge>
            </div>

            <CTable small bordered align="middle">
              <CTableHead>
                <CTableRow>
                  <CTableHeaderCell>Product</CTableHeaderCell>
                  <CTableHeaderCell>Purchased</CTableHeaderCell>
                  <CTableHeaderCell>Unit Price</CTableHeaderCell>
                  <CTableHeaderCell style={{ width: 130 }}>Return Qty</CTableHeaderCell>
                </CTableRow>
              </CTableHead>
              <CTableBody>
                {(verifiedSale.items || []).map((item) => (
                  <CTableRow key={item.product}>
                    <CTableDataCell>{item.product_name} ({item.sku})</CTableDataCell>
                    <CTableDataCell>{item.quantity}</CTableDataCell>
                    <CTableDataCell>KES {Number(item.unit_price).toFixed(2)}</CTableDataCell>
                    <CTableDataCell>
                      <CFormInput
                        type="number"
                        size="sm"
                        min="0"
                        max={item.quantity}
                        value={returnQty[item.product] ?? 0}
                        onChange={(e) =>
                          setReturnQty((prev) => ({ ...prev, [item.product]: e.target.value }))
                        }
                      />
                    </CTableDataCell>
                  </CTableRow>
                ))}
              </CTableBody>
            </CTable>

            <CRow className="g-2 mt-2">
              <CCol md={6}>
                <CFormLabel className="small">Return Reason / Note</CFormLabel>
                <CFormInput size="sm" value={returnNote} onChange={(e) => setReturnNote(e.target.value)} />
              </CCol>
              <CCol md={6}>
                <CFormLabel className="small">Attach Return / Goods Received Document (optional)</CFormLabel>
                <CFormInput type="file" size="sm" onChange={(e) => setDocFile(e.target.files?.[0] || null)} />
              </CCol>
            </CRow>
          </div>
        )}
      </CModalBody>
      <CModalFooter>
        <CButton color="secondary" variant="outline" onClick={handleClose}>Close</CButton>
        {verifiedSale && (
          <CButton color="success" onClick={processReturn} disabled={loading || !verifiedSale.valid}>
            {loading ? 'Processing...' : 'Verify & Process Return'}
          </CButton>
        )}
      </CModalFooter>
    </CModal>
  )
}

export default QrReturnVerifyModal

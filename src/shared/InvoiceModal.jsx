import { useState } from 'react'
import { useSelector } from 'react-redux'
import {
  CAlert,
  CBadge,
  CButton,
  CCol,
  CFormInput,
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

const InvoiceModal = ({ sale, visible, onClose }) => {
  const store = useSelector((state) => state.storeSettings) || {}
  const [emailTo, setEmailTo] = useState('')
  const [emailStatus, setEmailStatus] = useState('')
  const [emailError, setEmailError] = useState('')
  const [sending, setSending] = useState(false)

  if (!sale) return null

  const currency = store.currency || 'KES'
  const statusLabel = sale.payment_status_label || (sale.status === 'completed' ? 'PAID IN FULL' : 'BALANCE DUE')
  const paymentRef = sale.mpesa_receipt || sale.payment_reference || sale.receipt_number

  const handleEmailInvoice = async () => {
    setSending(true)
    setEmailStatus('')
    setEmailError('')
    try {
      const { data } = await api.post(`/sales/${sale.id}/email-receipt/`, {
        email: emailTo || sale.customer_email || undefined,
      })
      setEmailStatus(data.detail || 'Invoice emailed.')
    } catch (err) {
      setEmailError(getApiError(err))
    } finally {
      setSending(false)
    }
  }

  return (
    <CModal visible={visible} onClose={onClose} size="lg">
      <CModalHeader>
        <CModalTitle>Tax Invoice — INV-{sale.receipt_number}</CModalTitle>
      </CModalHeader>
      <CModalBody id="smartstock-printable-invoice">
        <div className="d-flex flex-wrap justify-content-between align-items-start border-bottom pb-3 mb-3 gap-2">
          <div>
            <h3 className="fw-bold mb-1">TAX INVOICE</h3>
            <div className="small">Invoice No: <strong>INV-{sale.receipt_number}</strong></div>
            <div className="small text-body-secondary">Date Issued: {new Date(sale.created_at).toLocaleString()}</div>
            <div className="small text-body-secondary">
              eTIMS Control No: <code>{sale.etims_control_number || `ETIMS-${sale.receipt_number}`}</code>
            </div>
          </div>
          <div className="text-sm-end">
            <h5 className="fw-bold mb-0">{store.business_name || 'SmartStock POS'}</h5>
            <div className="small text-body-secondary">{store.address || 'Nairobi, Kenya'}</div>
            <div className="small text-body-secondary">
              {store.phone || '+254 700 000 000'} {store.email ? `| ${store.email}` : ''}
            </div>
            <div className="small fw-semibold">KRA PIN: {store.kra_pin || 'P000000000X'}</div>
          </div>
        </div>

        <CRow className="mb-3 small">
          <CCol sm={6}>
            <div className="text-body-secondary text-uppercase fw-semibold mb-1">Bill To</div>
            <div className="fw-semibold">{sale.customer_name || 'Walk-in Customer'}</div>
            {sale.customer_phone && <div>Phone: {sale.customer_phone}</div>}
            {sale.customer_email && <div>Email: {sale.customer_email}</div>}
          </CCol>
          <CCol sm={6} className="text-sm-end">
            <div className="text-body-secondary text-uppercase fw-semibold mb-1">Payment Proof</div>
            <div>
              <CBadge color={statusLabel === 'PAID IN FULL' ? 'success' : 'warning'}>{statusLabel}</CBadge>
            </div>
            <div className="mt-1">Method: <strong className="text-uppercase">{sale.payment_method?.replace('_', ' ')}</strong></div>
            <div>Ref Code: <strong>{paymentRef}</strong></div>
            <div>Processed By: {sale.cashier_name || 'Staff'}</div>
          </CCol>
        </CRow>

        <CTable small bordered align="middle">
          <CTableHead>
            <CTableRow>
              <CTableHeaderCell>#</CTableHeaderCell>
              <CTableHeaderCell>Item Description</CTableHeaderCell>
              <CTableHeaderCell className="text-end">Qty</CTableHeaderCell>
              <CTableHeaderCell className="text-end">Unit Price ({currency})</CTableHeaderCell>
              <CTableHeaderCell className="text-end">Line Total ({currency})</CTableHeaderCell>
            </CTableRow>
          </CTableHead>
          <CTableBody>
            {(sale.items || []).map((item, idx) => (
              <CTableRow key={item.id || idx}>
                <CTableDataCell>{idx + 1}</CTableDataCell>
                <CTableDataCell>{item.product_name}</CTableDataCell>
                <CTableDataCell className="text-end">{item.quantity}</CTableDataCell>
                <CTableDataCell className="text-end">{Number(item.unit_price).toFixed(2)}</CTableDataCell>
                <CTableDataCell className="text-end">{Number(item.line_total).toFixed(2)}</CTableDataCell>
              </CTableRow>
            ))}
          </CTableBody>
        </CTable>

        <CRow className="justify-content-end mt-2">
          <CCol md={5} className="small">
            <div className="d-flex justify-content-between py-1">
              <span>Subtotal</span>
              <span>{currency} {Number(sale.subtotal).toFixed(2)}</span>
            </div>
            {Number(sale.discount) > 0 && (
              <div className="d-flex justify-content-between py-1">
                <span>Discount</span>
                <span>- {currency} {Number(sale.discount).toFixed(2)}</span>
              </div>
            )}
            {Number(sale.shipping_fee) > 0 && (
              <div className="d-flex justify-content-between py-1">
                <span>Shipping / Delivery Fee</span>
                <span>{currency} {Number(sale.shipping_fee).toFixed(2)}</span>
              </div>
            )}
            <div className="d-flex justify-content-between py-1">
              <span>VAT ({Number(sale.tax_rate ?? store.vat_rate ?? 16).toFixed(0)}% incl.)</span>
              <span>{currency} {Number(sale.tax_amount ?? 0).toFixed(2)}</span>
            </div>
            <div className="d-flex justify-content-between fs-5 fw-bold border-top pt-2 mt-1">
              <span>Total Amount</span>
              <span>{currency} {Number(sale.total).toFixed(2)}</span>
            </div>
          </CCol>
        </CRow>

        <div className="d-flex flex-wrap justify-content-between align-items-center border-top mt-3 pt-3 gap-2">
          <div className="small text-body-secondary">
            <div>{store.refund_contact || 'Returns & Refunds: Contact store support within 7 days with original receipt.'}</div>
            <div>{store.receipt_footer || 'Thank you for your business!'}</div>
          </div>
          <img
            src={`https://api.qrserver.com/v1/create-qr-code/?size=84x84&data=${encodeURIComponent(
              `${window.location.origin}/#/verify/${sale.receipt_number}`,
            )}`}
            alt={`Invoice QR ${sale.receipt_number}`}
            width={84}
            height={84}
            className="bg-white p-1 rounded"
          />
        </div>

        {emailStatus && <CAlert color="success" className="mt-2 mb-0 py-2 small">{emailStatus}</CAlert>}
        {emailError && <CAlert color="danger" className="mt-2 mb-0 py-2 small">{emailError}</CAlert>}
      </CModalBody>
      <CModalFooter className="d-flex flex-wrap justify-content-between gap-2">
        <div className="d-flex gap-1">
          <CFormInput
            size="sm"
            type="email"
            placeholder={sale.customer_email || 'Email invoice to...'}
            value={emailTo}
            onChange={(e) => setEmailTo(e.target.value)}
            style={{ maxWidth: 210 }}
          />
          <CButton size="sm" color="info" variant="outline" onClick={handleEmailInvoice} disabled={sending}>
            {sending ? 'Sending...' : 'Email Invoice'}
          </CButton>
        </div>
        <div className="d-flex gap-2">
          <CButton color="secondary" variant="outline" onClick={onClose}>Close</CButton>
          <CButton color="primary" onClick={() => window.print()}>Print / Save PDF</CButton>
        </div>
      </CModalFooter>
    </CModal>
  )
}

export default InvoiceModal

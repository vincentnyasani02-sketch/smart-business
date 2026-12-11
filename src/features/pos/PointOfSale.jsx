import { useCallback, useEffect, useRef, useState } from 'react'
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
import ReceiptModal from '../../shared/ReceiptModal'
import { enqueueOfflineSale, getOfflineSales, syncOfflineSales } from '../../utils/offlineQueue'

const PointOfSale = () => {
  const [products, setProducts] = useState([])
  const [categories, setCategories] = useState([])
  const [customers, setCustomers] = useState([])
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [cart, setCart] = useState([])
  const [selectedCustomer, setSelectedCustomer] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('mpesa')
  const [phone, setPhone] = useState('')
  const [paymentRef, setPaymentRef] = useState('')
  const [cashTendered, setCashTendered] = useState('')
  const [discount, setDiscount] = useState(0)
  const [shippingFee, setShippingFee] = useState(0)

  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const [pendingSale, setPendingSale] = useState(null)
  const [paymentTx, setPaymentTx] = useState(null)
  const [receiptSale, setReceiptSale] = useState(null)

  const [custModalOpen, setCustModalOpen] = useState(false)
  const [newCustomer, setNewCustomer] = useState({ name: '', phone: '', email: '' })

  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true)
  const [offlineCount, setOfflineCount] = useState(() => getOfflineSales().length)
  const [barcodeInput, setBarcodeInput] = useState('')
  const [scannerOpen, setScannerOpen] = useState(false)

  const pollTimerRef = useRef(null)
  const videoRef = useRef(null)
  const streamRef = useRef(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const [prodRes, catRes, custRes] = await Promise.all([
        api.get('/inventory/products/'),
        api.get('/inventory/categories/'),
        api.get('/sales/customers/'),
      ])
      setProducts(Array.isArray(prodRes.data) ? prodRes.data : prodRes.data.results || [])
      setCategories(Array.isArray(catRes.data) ? catRes.data : catRes.data.results || [])
      setCustomers(Array.isArray(custRes.data) ? custRes.data : custRes.data.results || [])
    } catch (err) {
      setError(getApiError(err))
    } finally {
      setLoading(false)
    }
  }, [])

  const handleSyncOffline = useCallback(async () => {
    if (!navigator.onLine) return
    const result = await syncOfflineSales(api)
    setOfflineCount(getOfflineSales().length)
    if (result.synced > 0) {
      setMessage(`Synchronized ${result.synced} offline cash sale(s).`)
      loadData()
    }
  }, [loadData])

  useEffect(() => {
    loadData()
    const onOnline = () => {
      setIsOnline(true)
      handleSyncOffline()
    }
    const onOffline = () => setIsOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [loadData, handleSyncOffline])

  const filteredProducts = products.filter((p) => {
    const matchesCat = !categoryFilter || String(p.category) === categoryFilter
    const q = search.trim().toLowerCase()
    const matchesSearch =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      (p.barcode || '').toLowerCase().includes(q)
    return matchesCat && matchesSearch
  })

  const addToCart = (product) => {
    setError('')
    const available = Number(product.stock_quantity || 0)
    if (available <= 0) {
      setError(`${product.name} is out of stock.`)
      return
    }
    setCart((current) => {
      const existing = current.find((item) => item.id === product.id)
      if (existing) {
        if (existing.quantity + 1 > available) {
          setError(`Only ${available} units of ${product.name} available.`)
          return current
        }
        return current.map((item) =>
          item.id === product.id ? { ...item, quantity: item.quantity + 1 } : item,
        )
      }
      return [...current, { ...product, quantity: 1 }]
    })
  }

  const updateCartQty = (productId, delta) => {
    setError('')
    setCart((current) =>
      current
        .map((item) => {
          if (item.id !== productId) return item
          const nextQty = item.quantity + delta
          if (nextQty <= 0) return null
          if (nextQty > Number(item.stock_quantity || 0)) {
            setError(`Only ${item.stock_quantity} units of ${item.name} available.`)
            return item
          }
          return { ...item, quantity: nextQty }
        })
        .filter(Boolean),
    )
  }

  const removeFromCart = (productId) => {
    setCart((current) => current.filter((item) => item.id !== productId))
  }

  const subtotal = cart.reduce((sum, item) => sum + Number(item.selling_price) * item.quantity, 0)
  const numericDiscount = Math.max(0, Math.min(subtotal, Number(discount) || 0))
  const numericShipping = Math.max(0, Number(shippingFee) || 0)
  const total = Math.max(0, subtotal - numericDiscount + numericShipping)

  const checkPaymentStatus = useCallback(
    async (txId, saleId) => {
      try {
        const { data } = await api.post(`/payments/${txId}/query-status/`)
        setPaymentTx(data)
        if (data.status === 'success') {
          if (pollTimerRef.current) clearInterval(pollTimerRef.current)
          setMessage(`M-Pesa payment confirmed! Receipt: ${data.mpesa_receipt_number || 'Recorded'}`)
          const saleRes = await api.get(`/sales/${saleId}/`)
          setReceiptSale(saleRes.data)
          setPendingSale(null)
          setCart([])
          setDiscount(0)
          loadData()
        } else if (['failed', 'cancelled', 'timeout'].includes(data.status)) {
          if (pollTimerRef.current) clearInterval(pollTimerRef.current)
          setError(`Payment ${data.status}: ${data.result_description || 'Transaction was not completed.'}`)
        }
      } catch {
        // Ignore transient query errors while polling
      }
    },
    [loadData],
  )

  const initiateMpesaPush = async (saleObj) => {
    const { data: tx } = await api.post('/payments/stk-push/', {
      sale: saleObj.id,
      phone_number: phone,
    })
    setPaymentTx(tx)
    setMessage('M-Pesa STK Push sent! Ask customer to enter their M-Pesa PIN on their phone.')

    if (pollTimerRef.current) clearInterval(pollTimerRef.current)
    let attempts = 0
    pollTimerRef.current = setInterval(() => {
      attempts += 1
      if (attempts > 15) {
        clearInterval(pollTimerRef.current)
        return
      }
      checkPaymentStatus(tx.id, saleObj.id)
    }, 4000)
  }

  const completeSale = async () => {
    if (!cart.length) return
    if (!isOnline) {
      if (paymentMethod !== 'cash') {
        setError('Offline mode only supports Cash sales. M-Pesa requires internet connectivity.')
        return
      }
      enqueueOfflineSale({
        items: cart.map((item) => ({ product: item.id, quantity: item.quantity })),
        discount: numericDiscount.toFixed(2),
        customer: selectedCustomer ? Number(selectedCustomer) : undefined,
      })
      setOfflineCount(getOfflineSales().length)
      setCart([])
      setDiscount(0)
      setMessage('Offline Cash sale queued securely. It will sync automatically when connectivity returns.')
      return
    }
    if (paymentMethod === 'mpesa' && !phone.trim()) {
      setError('Enter the customer M-Pesa phone number (e.g. 0712345678).')
      return
    }

    setSubmitting(true)
    setError('')
    setMessage('')
    try {
      let saleObj = pendingSale
      if (!saleObj) {
        const payload = {
          items: cart.map((item) => ({ product: item.id, quantity: item.quantity })),
          payment_method: paymentMethod,
          discount: numericDiscount.toFixed(2),
          shipping_fee: numericShipping.toFixed(2),
          payment_reference: paymentRef.trim(),
        }
        if (selectedCustomer) payload.customer = Number(selectedCustomer)
        const saleResponse = await api.post('/sales/', payload)
        saleObj = saleResponse.data
      }

      if (paymentMethod === 'mpesa') {
        setPendingSale(saleObj)
        await initiateMpesaPush(saleObj)
      } else {
        setMessage(`Cash sale ${saleObj.receipt_number} completed.`)
        setReceiptSale(saleObj)
        setCart([])
        setDiscount(0)
        setPendingSale(null)
        loadData()
      }
    } catch (err) {
      setError(getApiError(err))
    } finally {
      setSubmitting(false)
    }
  }

  const handleQuickCustomer = async (e) => {
    e.preventDefault()
    try {
      const { data } = await api.post('/sales/customers/', newCustomer)
      setCustomers((prev) => [...prev, data])
      setSelectedCustomer(String(data.id))
      setCustModalOpen(false)
      setNewCustomer({ name: '', phone: '', email: '' })
    } catch (err) {
      setError(getApiError(err))
    }
  }

  const handleBarcodeLookup = (code) => {
    const trimmed = String(code || '').trim().toLowerCase()
    if (!trimmed) return
    const match = products.find(
      (p) => (p.barcode || '').toLowerCase() === trimmed || p.sku.toLowerCase() === trimmed,
    )
    if (match) {
      addToCart(match)
      setMessage(`Scanned: ${match.name}`)
      setBarcodeInput('')
    } else {
      setError(`No product found for barcode/SKU "${code}".`)
    }
  }

  const stopCameraScanner = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    setScannerOpen(false)
  }

  const startCameraScanner = async () => {
    setError('')
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera access is not available in this browser.')
      return
    }
    if (!('BarcodeDetector' in window)) {
      setError('Camera BarcodeDetector API is not supported in this browser. Use a USB scanner or search box.')
      return
    }
    setScannerOpen(true)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play()
      }
      const detector = new window.BarcodeDetector()
      const scanLoop = async () => {
        if (!streamRef.current || !videoRef.current) return
        try {
          const barcodes = await detector.detect(videoRef.current)
          if (barcodes.length > 0) {
            handleBarcodeLookup(barcodes[0].rawValue)
            stopCameraScanner()
            return
          }
        } catch {
          // Ignore single frame errors
        }
        requestAnimationFrame(scanLoop)
      }
      requestAnimationFrame(scanLoop)
    } catch {
      stopCameraScanner()
      setError('Unable to access camera. Check browser permissions.')
    }
  }

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center mb-4 gap-2">
        <h2 className="mb-0">Point of Sale</h2>
        <div className="d-flex align-items-center gap-2">
          <CBadge color={isOnline ? 'success' : 'warning'}>{isOnline ? 'Online' : 'Offline Mode (Cash Only)'}</CBadge>
          {offlineCount > 0 && (
            <CButton size="sm" color="info" onClick={handleSyncOffline} disabled={!isOnline}>
              Sync Offline Sales ({offlineCount})
            </CButton>
          )}
        </div>
      </div>
      {error && <CAlert color="danger" dismissible onClose={() => setError('')}>{error}</CAlert>}
      {message && <CAlert color="success" dismissible onClose={() => setMessage('')}>{message}</CAlert>}

      <CRow className="g-4">
        {/* Product Selection */}
        <CCol lg={7}>
          <CCard className="h-100">
            <CCardHeader className="fw-semibold">Select Products</CCardHeader>
            <CCardBody>
              <CRow className="g-2 mb-2">
                <CCol sm={8}>
                  <CFormInput
                    placeholder="USB Barcode Scanner: Scan or type barcode/SKU + Enter..."
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        handleBarcodeLookup(barcodeInput)
                      }
                    }}
                  />
                </CCol>
                <CCol sm={4}>
                  <CButton color="secondary" variant="outline" className="w-100" onClick={startCameraScanner}>
                    Camera Scan
                  </CButton>
                </CCol>
              </CRow>
              <CRow className="g-2 mb-3">
                <CCol sm={7}>
                  <CFormInput
                    placeholder="Search name, SKU, or barcode..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </CCol>
                <CCol sm={5}>
                  <CFormSelect value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                    <option value="">All Categories</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </CFormSelect>
                </CCol>
              </CRow>

              {loading ? (
                <div className="text-center py-4"><CSpinner color="primary" /></div>
              ) : (
                <CTable hover responsive align="middle" small>
                  <CTableHead>
                    <CTableRow>
                      <CTableHeaderCell>Product</CTableHeaderCell>
                      <CTableHeaderCell>Price (KES)</CTableHeaderCell>
                      <CTableHeaderCell>Available</CTableHeaderCell>
                      <CTableHeaderCell className="text-end">Add</CTableHeaderCell>
                    </CTableRow>
                  </CTableHead>
                  <CTableBody>
                    {filteredProducts.map((p) => (
                      <CTableRow key={p.id}>
                        <CTableDataCell>
                          <div className="fw-semibold">{p.name}</div>
                          <div className="small text-body-secondary">{p.sku}</div>
                        </CTableDataCell>
                        <CTableDataCell>{Number(p.selling_price).toFixed(2)}</CTableDataCell>
                        <CTableDataCell>
                          <CBadge color={p.stock_quantity > 5 ? 'success' : p.stock_quantity > 0 ? 'warning' : 'danger'}>
                            {p.stock_quantity}
                          </CBadge>
                        </CTableDataCell>
                        <CTableDataCell className="text-end">
                          <CButton size="sm" color="primary" disabled={p.stock_quantity <= 0} onClick={() => addToCart(p)}>
                            + Add
                          </CButton>
                        </CTableDataCell>
                      </CTableRow>
                    ))}
                    {!filteredProducts.length && (
                      <CTableRow>
                        <CTableDataCell colSpan={4} className="text-center py-4 text-body-secondary">
                          No matching products found.
                        </CTableDataCell>
                      </CTableRow>
                    )}
                  </CTableBody>
                </CTable>
              )}
            </CCardBody>
          </CCard>
        </CCol>

        {/* Cart & Checkout */}
        <CCol lg={5}>
          <CCard className="h-100">
            <CCardHeader className="fw-semibold d-flex justify-content-between align-items-center">
              <span>Current Cart</span>
              {pendingSale && <CBadge color="warning">Pending Payment: {pendingSale.receipt_number}</CBadge>}
            </CCardHeader>
            <CCardBody className="d-flex flex-column gap-3">
              <div className="d-flex gap-2">
                <CFormSelect value={selectedCustomer} onChange={(e) => setSelectedCustomer(e.target.value)}>
                  <option value="">Walk-in Customer</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>{c.name} ({c.phone})</option>
                  ))}
                </CFormSelect>
                <CButton color="secondary" variant="outline" onClick={() => setCustModalOpen(true)}>+ New</CButton>
              </div>

              <CTable small responsive align="middle">
                <CTableHead>
                  <CTableRow>
                    <CTableHeaderCell>Item</CTableHeaderCell>
                    <CTableHeaderCell>Qty</CTableHeaderCell>
                    <CTableHeaderCell className="text-end">Subtotal</CTableHeaderCell>
                    <CTableHeaderCell></CTableHeaderCell>
                  </CTableRow>
                </CTableHead>
                <CTableBody>
                  {cart.map((item) => (
                    <CTableRow key={item.id}>
                      <CTableDataCell>
                        <div className="fw-semibold">{item.name}</div>
                        <small className="text-body-secondary">KES {Number(item.selling_price).toFixed(2)}</small>
                      </CTableDataCell>
                      <CTableDataCell>
                        <div className="d-inline-flex align-items-center gap-1">
                          <CButton size="sm" color="secondary" variant="outline" onClick={() => updateCartQty(item.id, -1)}>-</CButton>
                          <span className="px-1">{item.quantity}</span>
                          <CButton size="sm" color="secondary" variant="outline" onClick={() => updateCartQty(item.id, 1)}>+</CButton>
                        </div>
                      </CTableDataCell>
                      <CTableDataCell className="text-end">
                        {(Number(item.selling_price) * item.quantity).toFixed(2)}
                      </CTableDataCell>
                      <CTableDataCell className="text-end">
                        <CButton size="sm" color="danger" variant="ghost" onClick={() => removeFromCart(item.id)}>×</CButton>
                      </CTableDataCell>
                    </CTableRow>
                  ))}
                  {!cart.length && (
                    <CTableRow>
                      <CTableDataCell colSpan={4} className="text-center py-4 text-body-secondary">
                        Cart is empty. Select products on the left.
                      </CTableDataCell>
                    </CTableRow>
                  )}
                </CTableBody>
              </CTable>

              <CRow className="g-2">
                <CCol sm={4}>
                  <CFormLabel>Payment Method</CFormLabel>
                  <CFormSelect value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} disabled={!!pendingSale}>
                    <option value="mpesa">M-Pesa (STK Push)</option>
                    <option value="cash">Cash</option>
                    <option value="card">Card</option>
                    <option value="bank_transfer">Bank Transfer</option>
                  </CFormSelect>
                </CCol>
                <CCol sm={4}>
                  <CFormLabel>Discount (KES)</CFormLabel>
                  <CFormInput type="number" min="0" value={discount} onChange={(e) => setDiscount(e.target.value)} disabled={!!pendingSale} />
                </CCol>
                <CCol sm={4}>
                  <CFormLabel>Shipping / Fee</CFormLabel>
                  <CFormInput type="number" min="0" value={shippingFee} onChange={(e) => setShippingFee(e.target.value)} disabled={!!pendingSale} />
                </CCol>
              </CRow>

              {paymentMethod === 'mpesa' ? (
                <div>
                  <CFormLabel>Customer M-Pesa Phone Number</CFormLabel>
                  <CFormInput
                    placeholder="0712345678 or 254712345678"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </div>
              ) : paymentMethod === 'cash' ? (
                <div>
                  <CFormLabel>Cash Tendered (KES)</CFormLabel>
                  <CFormInput
                    type="number"
                    min="0"
                    placeholder="Enter cash received from customer"
                    value={cashTendered}
                    onChange={(e) => setCashTendered(e.target.value)}
                  />
                  {Number(cashTendered) > 0 && (
                    <div className={`small mt-1 fw-semibold ${Number(cashTendered) >= total ? 'text-success' : 'text-danger'}`}>
                      {Number(cashTendered) >= total
                        ? `Change Due: KES ${(Number(cashTendered) - total).toFixed(2)}`
                        : `Short by: KES ${(total - Number(cashTendered)).toFixed(2)}`}
                    </div>
                  )}
                </div>
              ) : (
                <div>
                  <CFormLabel>Card / Bank Reference Code</CFormLabel>
                  <CFormInput
                    placeholder="Enter transaction reference"
                    value={paymentRef}
                    onChange={(e) => setPaymentRef(e.target.value)}
                  />
                </div>
              )}

              <div className="border-top pt-3">
                <div className="d-flex justify-content-between">
                  <span>Subtotal</span>
                  <span>KES {subtotal.toFixed(2)}</span>
                </div>
                <div className="d-flex justify-content-between fs-5 fw-bold mt-1">
                  <span>Total Payable</span>
                  <span>KES {total.toFixed(2)}</span>
                </div>
              </div>

              {paymentTx && paymentTx.status === 'pending' && (
                <CAlert color="info" className="mb-0 d-flex justify-content-between align-items-center">
                  <div className="d-flex align-items-center gap-2">
                    <CSpinner size="sm" />
                    <span>Waiting for M-Pesa PIN confirmation...</span>
                  </div>
                  <CButton size="sm" color="info" variant="outline" onClick={() => checkPaymentStatus(paymentTx.id, pendingSale?.id)}>
                    Verify Now
                  </CButton>
                </CAlert>
              )}

              <CButton
                color="success"
                size="lg"
                disabled={!cart.length || submitting}
                onClick={completeSale}
              >
                {submitting
                  ? 'Processing...'
                  : pendingSale
                    ? 'Retry M-Pesa STK Push'
                    : paymentMethod === 'mpesa'
                      ? 'Send M-Pesa STK Push'
                      : 'Complete Cash Sale'}
              </CButton>
            </CCardBody>
          </CCard>
        </CCol>
      </CRow>

      {/* Quick Customer Registration Modal */}
      <CModal visible={custModalOpen} onClose={() => setCustModalOpen(false)}>
        <CModalHeader><CModalTitle>Register Customer</CModalTitle></CModalHeader>
        <CForm onSubmit={handleQuickCustomer}>
          <CModalBody className="d-flex flex-column gap-3">
            <div>
              <CFormLabel>Full Name</CFormLabel>
              <CFormInput required value={newCustomer.name} onChange={(e) => setNewCustomer({ ...newCustomer, name: e.target.value })} />
            </div>
            <div>
              <CFormLabel>Phone Number</CFormLabel>
              <CFormInput required value={newCustomer.phone} onChange={(e) => setNewCustomer({ ...newCustomer, phone: e.target.value })} />
            </div>
            <div>
              <CFormLabel>Email (optional)</CFormLabel>
              <CFormInput type="email" value={newCustomer.email} onChange={(e) => setNewCustomer({ ...newCustomer, email: e.target.value })} />
            </div>
          </CModalBody>
          <CModalFooter>
            <CButton color="secondary" variant="outline" onClick={() => setCustModalOpen(false)}>Cancel</CButton>
            <CButton color="primary" type="submit">Save Customer</CButton>
          </CModalFooter>
        </CForm>
      </CModal>

      <ReceiptModal sale={receiptSale} visible={!!receiptSale} onClose={() => setReceiptSale(null)} />

      <CModal visible={scannerOpen} onClose={stopCameraScanner}>
        <CModalHeader><CModalTitle>Camera Barcode Scanner</CModalTitle></CModalHeader>
        <CModalBody className="text-center">
          <video ref={videoRef} style={{ width: '100%', borderRadius: 8 }} muted playsInline />
          <div className="small text-body-secondary mt-2">Point camera at product barcode.</div>
        </CModalBody>
        <CModalFooter>
          <CButton color="secondary" onClick={stopCameraScanner}>Close</CButton>
        </CModalFooter>
      </CModal>
    </>
  )
}

export default PointOfSale

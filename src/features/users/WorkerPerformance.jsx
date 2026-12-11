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
  CFormInput,
  CRow,
  CSpinner,
  CTable,
  CTableBody,
  CTableDataCell,
  CTableHead,
  CTableHeaderCell,
  CTableRow,
} from '@coreui/react'
import { CChartBar } from '@coreui/react-chartjs'
import api, { getApiError } from '../../services/api'

const WorkerPerformance = () => {
  const user = useSelector((state) => state.user)
  const isAdmin = user?.role === 'ADMIN' || user?.role === 'MANAGER' || user?.is_staff

  const [workers, setWorkers] = useState([])
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadPerformance = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = {}
      if (dateFrom) params.date_from = dateFrom
      if (dateTo) params.date_to = dateTo
      const { data } = await api.get('/reports/cashier-performance/', { params })
      setWorkers(Array.isArray(data) ? data : [])
    } catch (err) {
      setError(getApiError(err))
    } finally {
      setLoading(false)
    }
  }, [dateFrom, dateTo])

  useEffect(() => {
    if (isAdmin) loadPerformance()
    else setLoading(false)
  }, [isAdmin, loadPerformance])

  if (!isAdmin) {
    return <CAlert color="danger">Administrator access is required to track worker performance.</CAlert>
  }

  return (
    <>
      <h2 className="mb-4">Worker &amp; Cashier Performance</h2>
      {error && <CAlert color="warning">{error}</CAlert>}

      <CCard className="mb-4">
        <CCardBody>
          <CRow className="g-2 align-items-end">
            <CCol sm={4}>
              <label className="form-label">From Date</label>
              <CFormInput type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
            </CCol>
            <CCol sm={4}>
              <label className="form-label">To Date</label>
              <CFormInput type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
            </CCol>
            <CCol sm={4}>
              <CButton color="secondary" variant="outline" onClick={() => { setDateFrom(''); setDateTo('') }}>
                Clear Filters
              </CButton>
            </CCol>
          </CRow>
        </CCardBody>
      </CCard>

      {loading ? (
        <div className="text-center py-5"><CSpinner color="primary" /></div>
      ) : (
        <CRow className="g-4">
          <CCol xs={12}>
            <CCard>
              <CCardHeader className="fw-semibold">Revenue by Worker (KES)</CCardHeader>
              <CCardBody>
                <CChartBar
                  data={{
                    labels: workers.map((w) => w.full_name || w.username),
                    datasets: [
                      {
                        label: 'Total Revenue (KES)',
                        backgroundColor: '#3399ff',
                        borderRadius: 6,
                        data: workers.map((w) => Number(w.total_revenue)),
                      },
                    ],
                  }}
                />
              </CCardBody>
            </CCard>
          </CCol>

          <CCol xs={12}>
            <CCard>
              <CCardHeader className="fw-semibold">Detailed Worker Sales Breakdown</CCardHeader>
              <CCardBody>
                <CTable hover responsive align="middle">
                  <CTableHead>
                    <CTableRow>
                      <CTableHeaderCell>Worker</CTableHeaderCell>
                      <CTableHeaderCell>Role</CTableHeaderCell>
                      <CTableHeaderCell>Today Sales</CTableHeaderCell>
                      <CTableHeaderCell>Today Revenue</CTableHeaderCell>
                      <CTableHeaderCell>Total Sales</CTableHeaderCell>
                      <CTableHeaderCell>Cash (KES)</CTableHeaderCell>
                      <CTableHeaderCell>M-Pesa (KES)</CTableHeaderCell>
                      <CTableHeaderCell>Avg Basket</CTableHeaderCell>
                      <CTableHeaderCell>Total Revenue (KES)</CTableHeaderCell>
                    </CTableRow>
                  </CTableHead>
                  <CTableBody>
                    {workers.map((w) => (
                      <CTableRow key={w.user_id}>
                        <CTableDataCell>
                          <div className="fw-semibold">{w.full_name}</div>
                          <small className="text-body-secondary">@{w.username}</small>
                        </CTableDataCell>
                        <CTableDataCell>
                          <CBadge color={w.role === 'ADMIN' ? 'info' : 'secondary'}>{w.role}</CBadge>
                        </CTableDataCell>
                        <CTableDataCell>{w.today_sales_count}</CTableDataCell>
                        <CTableDataCell>KES {Number(w.today_revenue).toLocaleString(undefined, { minimumFractionDigits: 2 })}</CTableDataCell>
                        <CTableDataCell className="fw-semibold">{w.sales_count}</CTableDataCell>
                        <CTableDataCell>{Number(w.cash_total).toFixed(2)}</CTableDataCell>
                        <CTableDataCell>{Number(w.mpesa_total).toFixed(2)}</CTableDataCell>
                        <CTableDataCell>{Number(w.average_sale).toFixed(2)}</CTableDataCell>
                        <CTableDataCell className="fw-bold text-success">
                          KES {Number(w.total_revenue).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </CTableDataCell>
                      </CTableRow>
                    ))}
                    {!workers.length && (
                      <CTableRow><CTableDataCell colSpan={9} className="text-center py-4 text-body-secondary">No worker records found.</CTableDataCell></CTableRow>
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

export default WorkerPerformance

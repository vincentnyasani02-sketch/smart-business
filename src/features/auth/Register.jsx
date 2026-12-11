import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  CAlert,
  CButton,
  CCard,
  CCardBody,
  CCol,
  CContainer,
  CForm,
  CFormInput,
  CFormLabel,
  CFormSelect,
  CRow,
} from '@coreui/react'
import api, { getApiError } from '../../services/api'
import PasswordInput from '../../shared/PasswordInput'

const Register = () => {
  const [form, setForm] = useState({
    username: '',
    email: '',
    phone: '',
    role: 'CASHIER',
    password: '',
    first_name: '',
    last_name: '',
  })
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(false)

  const update = (event) => {
    setForm({ ...form, [event.target.name]: event.target.value })
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')
    setNotice('')
    setLoading(true)

    try {
      const { data } = await api.post('/accounts/register/', form)
      setNotice(
        data.detail ||
          'Account created! Check your email and wait for administrator verification before signing in.',
      )
      setForm({
        username: '',
        email: '',
        phone: '',
        role: 'CASHIER',
        password: '',
        first_name: '',
        last_name: '',
      })
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="bg-body-tertiary min-vh-100 d-flex flex-row align-items-center">
      <CContainer>
        <CRow className="justify-content-center">
          <CCol md={8} lg={5}>
            <CCard className="p-4">
              <CCardBody>
                <h2 className="h4 text-center mb-4">Create SmartStock account</h2>
                {error && <CAlert color="danger">{error}</CAlert>}
                {notice && <CAlert color="success">{notice}</CAlert>}
                <CForm onSubmit={handleSubmit} className="row gy-3">
                  <CCol xs={12}>
                    <CFormLabel htmlFor="username">Username</CFormLabel>
                    <CFormInput id="username" name="username" value={form.username} onChange={update} required />
                  </CCol>
                  <CCol xs={6}>
                    <CFormLabel htmlFor="first_name">First name</CFormLabel>
                    <CFormInput id="first_name" name="first_name" value={form.first_name} onChange={update} />
                  </CCol>
                  <CCol xs={6}>
                    <CFormLabel htmlFor="last_name">Last name</CFormLabel>
                    <CFormInput id="last_name" name="last_name" value={form.last_name} onChange={update} />
                  </CCol>
                  <CCol xs={12}>
                    <CFormLabel htmlFor="email">Email</CFormLabel>
                    <CFormInput id="email" name="email" type="email" value={form.email} onChange={update} required />
                  </CCol>
                  <CCol xs={6}>
                    <CFormLabel htmlFor="phone">Phone</CFormLabel>
                    <CFormInput id="phone" name="phone" value={form.phone} onChange={update} />
                  </CCol>
                  <CCol xs={6}>
                    <CFormLabel htmlFor="role">Requested Role</CFormLabel>
                    <CFormSelect id="role" name="role" value={form.role} onChange={update}>
                      <option value="CASHIER">Cashier</option>
                      <option value="GOODS_RECEIVER">Goods Receiver</option>
                      <option value="MANAGER">Shop Manager</option>
                    </CFormSelect>
                  </CCol>
                  <CCol xs={12}>
                    <CFormLabel htmlFor="password">Password</CFormLabel>
                    <PasswordInput id="password" name="password" value={form.password} onChange={update} required />
                  </CCol>
                  <CCol xs={12}>
                    <CButton color="primary" type="submit" className="w-100" disabled={loading}>
                      {loading ? 'Creating account...' : 'Create account'}
                    </CButton>
                  </CCol>
                </CForm>
                <div className="text-center mt-3">
                  Already have an account? <Link to="/authentication/login">Sign in</Link>
                </div>
              </CCardBody>
            </CCard>
          </CCol>
        </CRow>
      </CContainer>
    </div>
  )
}

export default Register

import { useState } from 'react'
import { useParams } from 'react-router-dom'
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
  CRow,
} from '@coreui/react'
import api, { getApiError } from '../../../services/api'
import PasswordInput from '../../../shared/PasswordInput'

const ChangePassword = () => {
  const { uidb64, token } = useParams()
  const [form, setForm] = useState({
    old_password: '',
    new_password: '',
    confirm_password: '',
  })
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')
    setMessage('')
    setLoading(true)
    try {
      const { data } = uidb64 && token
        ? await api.post('/accounts/password-reset-confirm/', { uidb64, token, new_password: form.new_password, confirm_password: form.confirm_password })
        : await api.post('/accounts/change-password/', form)
      setMessage(data.detail)
      setForm({ old_password: '', new_password: '', confirm_password: '' })
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setLoading(false)
    }
  }

  const update = (event) => setForm({ ...form, [event.target.name]: event.target.value })

  return (
    <div className="bg-body-tertiary min-vh-100 d-flex flex-row align-items-center">
      <CContainer>
        <CRow className="justify-content-center">
          <CCol md={6}>
            <CCard className="mx-4">
              <CCardBody className="p-4">
                <CForm onSubmit={handleSubmit}>
                  <h1>Change password</h1>
                  {message && <CAlert color="success">{message}</CAlert>}
                  {error && <CAlert color="danger">{error}</CAlert>}
                  {!uidb64 && (
                    <div className="mb-3">
                      <CFormLabel htmlFor="old-password">Current password</CFormLabel>
                      <PasswordInput
                        id="old-password"
                        name="old_password"
                        value={form.old_password}
                        onChange={update}
                        required
                      />
                    </div>
                  )}
                  <div className="mb-3">
                    <CFormLabel htmlFor="new-password">New password</CFormLabel>
                    <PasswordInput
                      id="new-password"
                      name="new_password"
                      value={form.new_password}
                      onChange={update}
                      required
                    />
                  </div>
                  <div className="mb-4">
                    <CFormLabel htmlFor="confirm-password">Confirm new password</CFormLabel>
                    <PasswordInput
                      id="confirm-password"
                      name="confirm_password"
                      value={form.confirm_password}
                      onChange={update}
                      required
                    />
                  </div>
                  <div className="d-grid">
                    <CButton color="primary" type="submit" disabled={loading}>
                      {loading ? 'Saving...' : 'Set new password'}
                    </CButton>
                  </div>
                </CForm>
              </CCardBody>
            </CCard>
          </CCol>
        </CRow>
      </CContainer>
    </div>
  )
}

export default ChangePassword

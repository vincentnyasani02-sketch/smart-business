import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useDispatch } from 'react-redux'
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
import api, { clearAuthStorage, getApiError } from '../../services/api'
import { login } from '../../services/auth'
import PasswordInput from '../../shared/PasswordInput'

const Login = () => {
  const navigate = useNavigate()
  const dispatch = useDispatch()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [challenge, setChallenge] = useState(null)
  const [otp, setOtp] = useState('')
  const [otpSentAt, setOtpSentAt] = useState(null)

  const completeLogin = async (tokens) => {
    localStorage.setItem('smartstock_access', tokens.access)
    localStorage.setItem('smartstock_refresh', tokens.refresh)
    const profileRes = await api.get('/accounts/profile/')
    localStorage.setItem('smartstock_user', JSON.stringify(profileRes.data))
    dispatch({ type: 'set', user: profileRes.data })
    const role = profileRes.data?.is_staff ? 'ADMIN' : profileRes.data?.role || 'CASHIER'
    const target =
      role === 'ADMIN' || role === 'MANAGER'
        ? '/dashboard'
        : role === 'GOODS_RECEIVER'
          ? '/suppliers'
          : '/pos'
    navigate(target, { replace: true })
  }

  const handleLogin = async (event) => {
    event.preventDefault()
    setError('')
    setLoading(true)
    clearAuthStorage()

    try {
      const { data } = await login(username, password)
      if (data.requires_2fa) {
        setChallenge(data)
      } else {
        await completeLogin(data)
      }
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setLoading(false)
    }
  }

  const handleVerifyOtp = async (event) => {
    event.preventDefault()
    setError('')
    setLoading(true)
    try {
      const { data } = await api.post('/accounts/verify-otp/', { challenge_id: challenge.challenge_id, code: otp })
      await completeLogin(data)
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setLoading(false)
    }
  }

  const handleResendOtp = async () => {
    setError('')
    setLoading(true)
    try {
      const { data } = await api.post('/accounts/resend-otp/', { challenge_id: challenge.challenge_id })
      setChallenge(data)
      setOtp('')
      setOtpSentAt(Date.now())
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
          <CCol md={8} lg={6} xl={5}>
            <div className="d-flex flex-column gap-4">
              <div className="text-center">
                <h1 className="h2 fw-bold mb-1">SmartStock POS</h1>
                <p className="text-body-secondary mb-0">Smart Business. Smarter Inventory.</p>
              </div>
              <CCard className="p-4 shadow-sm">
                <CCardBody className="d-flex flex-column gap-4">
                  <h2 className="h5 text-center mb-0">Sign in to your account</h2>
                  {error && <CAlert color="danger">{error}</CAlert>}
                  <CForm onSubmit={challenge ? handleVerifyOtp : handleLogin} className="row gy-3">
                    {!challenge ? (
                      <>
                        <CCol xs={12}>
                          <CFormLabel htmlFor="username">Username</CFormLabel>
                          <CFormInput
                            id="username"
                            value={username}
                            onChange={(event) => setUsername(event.target.value)}
                            placeholder="Enter username"
                            autoComplete="username"
                            required
                            disabled={loading}
                          />
                        </CCol>
                        <CCol xs={12}>
                          <CFormLabel htmlFor="password">Password</CFormLabel>
                          <PasswordInput
                            id="password"
                            value={password}
                            onChange={(event) => setPassword(event.target.value)}
                            placeholder="Enter password"
                            autoComplete="current-password"
                            required
                            disabled={loading}
                          />
                        </CCol>
                      </>
                    ) : (
                      <CCol xs={12}>
                        <p className="text-center text-body-secondary mb-1">Enter the 6-digit code sent to</p>
                        <p className="text-center fw-semibold mb-3">{challenge.masked_email}</p>
                        <CFormLabel htmlFor="otp">Verification code</CFormLabel>
                        <CFormInput
                          id="otp"
                          value={otp}
                          onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="123456"
                          inputMode="numeric"
                          maxLength={6}
                          autoComplete="one-time-code"
                          required
                          disabled={loading}
                        />
                        <p className="text-center text-body-secondary mt-2 mb-0">
                          {otpSentAt
                            ? `Enter the code sent to ${challenge.masked_email}. The code is valid for 10 minutes.`
                            : 'You can request a new code if you didn’t receive the one we sent.'}
                        </p>
                      </CCol>
                    )}
                    <CCol xs={12} className="pt-2">
                      <CButton color="primary" type="submit" className="w-100" disabled={loading || (challenge && otp.length !== 6)}>
                        {loading ? 'Please wait...' : challenge ? 'Verify and sign in' : 'Sign in'}
                      </CButton>
                      {challenge && (
                        <>
                          <CButton
                            color="link"
                            type="button"
                            className="w-100 mt-2"
                            onClick={() => {
                              setChallenge(null)
                              setOtp('')
                              setError('')
                            }}
                          >
                            Back to login
                          </CButton>
                          <CButton
                            color="link"
                            type="button"
                            className="w-100 mt-2"
                            onClick={handleResendOtp}
                            disabled={loading}
                          >
                            Resend OTP
                          </CButton>
                        </>
                      )}
                    </CCol>
                  </CForm>
                  <div className="text-center">
                    <Link to="/authentication/reset-password">Forgot password?</Link>
                  </div>
                  <div className="text-center">
                    <small className="text-body-secondary">
                      Don't have an account?{' '}
                      <Link to="/authentication/register" className="text-decoration-none">
                        Sign up
                      </Link>
                    </small>
                  </div>
                </CCardBody>
              </CCard>
            </div>
          </CCol>
        </CRow>
      </CContainer>
    </div>
  )
}

export default Login

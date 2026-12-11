import axios from 'axios'

const baseURL = import.meta.env.VITE_API_BASE_URL || '/api'

const api = axios.create({
  baseURL,
  headers: { 'Content-Type': 'application/json' },
})

const PUBLIC_AUTH_PATHS = [
  '/accounts/login/',
  '/accounts/verify-otp/',
  '/accounts/resend-otp/',
  '/accounts/register/',
  '/accounts/password-reset/',
  '/accounts/token/refresh/',
]

const isPublicAuthUrl = (url = '') => PUBLIC_AUTH_PATHS.some((path) => url.includes(path))

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('smartstock_access')
  if (token && !isPublicAuthUrl(config.url)) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

let isRefreshing = false
let refreshQueue = []

const processQueue = (error, token = null) => {
  refreshQueue.forEach(({ resolve, reject }) => {
    if (error) reject(error)
    else resolve(token)
  })
  refreshQueue = []
}

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config
    if (
      error?.response?.status === 401 &&
      !originalRequest._retry &&
      !isPublicAuthUrl(originalRequest.url)
    ) {
      const refresh = localStorage.getItem('smartstock_refresh')
      if (!refresh) {
        clearAuthStorage()
        window.location.hash = '#/authentication/login'
        return Promise.reject(error)
      }

      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          refreshQueue.push({ resolve, reject })
        }).then((token) => {
          originalRequest.headers.Authorization = `Bearer ${token}`
          return api(originalRequest)
        })
      }

      originalRequest._retry = true
      isRefreshing = true
      try {
        const { data } = await axios.post(`${baseURL}/accounts/token/refresh/`, { refresh })
        localStorage.setItem('smartstock_access', data.access)
        processQueue(null, data.access)
        originalRequest.headers.Authorization = `Bearer ${data.access}`
        return api(originalRequest)
      } catch (refreshError) {
        processQueue(refreshError, null)
        clearAuthStorage()
        window.location.hash = '#/authentication/login'
        return Promise.reject(refreshError)
      } finally {
        isRefreshing = false
      }
    }
    return Promise.reject(error)
  },
)

export const clearAuthStorage = () => {
  localStorage.removeItem('smartstock_access')
  localStorage.removeItem('smartstock_refresh')
  localStorage.removeItem('smartstock_user')
}

export const logoutUser = async () => {
  const refresh = localStorage.getItem('smartstock_refresh')
  try {
    await api.post('/accounts/logout/', { refresh })
  } catch {
    // Proceed with client-side cleanup even if backend is unreachable
  } finally {
    clearAuthStorage()
    window.location.hash = '#/authentication/login'
  }
}

export const getApiError = (error) => {
  if (error?.response?.data) {
    const data = error.response.data
    if (typeof data === 'string') return data
    if (data.detail) return data.detail
    const firstKey = Object.keys(data)[0]
    if (firstKey) {
      const value = data[firstKey]
      return Array.isArray(value) ? value[0] : String(value)
    }
  }
  return 'The server is unavailable. Start the Django backend and try again.'
}

export default api

/**
 * AppHeader Component
 *
 * Main application header with navigation, theme switcher, and user menu.
 * Features include:
 * - Sidebar toggle button
 * - Search button with keyboard shortcut and recent searches modal
 * - Primary navigation links
 * - Notification and action icons
 * - Theme switcher (light/dark/auto)
 * - User dropdown menu
 * - Breadcrumb navigation
 * - Sticky positioning with scroll shadow effect
 *
 * @component
 * @example
 * return (
 *   <AppHeader />
 * )
 */

import React, { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSelector, useDispatch } from 'react-redux'
import {
  CBadge,
  CContainer,
  CDropdown,
  CDropdownItem,
  CDropdownMenu,
  CDropdownToggle,
  CFormInput,
  CHeader,
  CHeaderNav,
  CHeaderToggler,
  CListGroup,
  CListGroupItem,
  CModal,
  CModalBody,
  CModalHeader,
  CModalTitle,
  CNavLink,
  CNavItem,
  CSearchButton,
  useColorModes,
} from '@coreui/react'
import CIcon from '@coreui/icons-react'
import {
  cilBell,
  cilContrast,
  cilEnvelopeOpen,
  cilList,
  cilMenu,
  cilMoon,
  cilSun,
} from '@coreui/icons'
import navigation from '../app/navigation'
import AppBreadcrumb from '../shared/AppBreadcrumb'
import { AppHeaderDropdown } from './header/index'

/**
 * AppHeader functional component
 *
 * Manages header UI including:
 * - Redux integration for sidebar state
 * - Theme management with CoreUI useColorModes hook
 * - Scroll-based shadow effect
 * - Responsive navigation
 *
 * @returns {React.ReactElement} Header component with navigation and controls
 */
const AppHeader = () => {
  const headerRef = useRef()
  const navigate = useNavigate()
  const { colorMode, setColorMode } = useColorModes('smartstock-theme')
  const [searchVisible, setSearchVisible] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  const dispatch = useDispatch()
  const sidebarShow = useSelector((state) => state.sidebarShow)
  const user = useSelector((state) => state.user)
  const isAdmin = user?.role === 'ADMIN' || user?.is_staff

  useEffect(() => {
    const handleScroll = () => {
      headerRef.current &&
        headerRef.current.classList.toggle('shadow-sm', document.documentElement.scrollTop > 0)
    }

    document.addEventListener('scroll', handleScroll)
    return () => document.removeEventListener('scroll', handleScroll)
  }, [])

  const searchResults = navigation.filter((item) => {
    if (!item.to || typeof item.name !== 'string') return false
    if (item.adminOnly && !isAdmin) return false
    return item.name.toLowerCase().includes(searchQuery.toLowerCase())
  })

  return (
    <CHeader position="sticky" className="mb-4 p-0" ref={headerRef}>
      <CContainer className="border-bottom px-4" fluid>
        <CHeaderToggler
          onClick={() => dispatch({ type: 'set', sidebarShow: !sidebarShow })}
          style={{ marginInlineStart: '-14px' }}
        >
          <CIcon icon={cilMenu} size="lg" />
        </CHeaderToggler>
        <CSearchButton
          onTrigger={() => setSearchVisible(true)}
          aria-label="Open search dialog"
          aria-controls="app-header-search-modal"
        />
        <CModal
          id="app-header-search-modal"
          visible={searchVisible}
          onClose={() => setSearchVisible(false)}
          aria-labelledby="app-header-search-modal-title"
        >
          <CModalHeader>
            <CModalTitle id="app-header-search-modal-title" className="w-100">
              <CFormInput
                type="search"
                placeholder="Search"
                aria-label="Search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </CModalTitle>
          </CModalHeader>
          <CModalBody>
            <p className="text-body-secondary small mb-2">SmartStock pages</p>
            <CListGroup flush>
              {searchResults.map((item) => (
                <CListGroupItem
                  key={item.to}
                  as="button"
                  type="button"
                  className="d-flex justify-content-between align-items-center"
                  onClick={() => {
                    navigate(item.to)
                    setSearchVisible(false)
                    setSearchQuery('')
                  }}
                >
                  {item.name}
                  <CBadge color="secondary" shape="rounded-pill">Open</CBadge>
                </CListGroupItem>
              ))}
              {!searchResults.length && (
                <CListGroupItem className="text-body-secondary">No matching page found.</CListGroupItem>
              )}
            </CListGroup>
          </CModalBody>
        </CModal>
        {isAdmin && (
          <CHeaderNav className="ms-auto">
            <CNavItem>
              <CNavLink as="button" type="button" onClick={() => navigate('/notifications')} aria-label="Notifications">
                <CIcon icon={cilBell} size="lg" />
              </CNavLink>
            </CNavItem>
            <CNavItem>
              <CNavLink as="button" type="button" onClick={() => navigate('/sales')} aria-label="Sales">
                <CIcon icon={cilList} size="lg" />
              </CNavLink>
            </CNavItem>
            <CNavItem>
              <CNavLink as="button" type="button" onClick={() => navigate('/customers')} aria-label="Customers">
                <CIcon icon={cilEnvelopeOpen} size="lg" />
              </CNavLink>
            </CNavItem>
          </CHeaderNav>
        )}
        <CHeaderNav className={isAdmin ? '' : 'ms-auto'}>
          <li className="nav-item py-1">
            <div className="vr h-100 mx-2 text-body text-opacity-75"></div>
          </li>
          <CDropdown variant="nav-item" placement="bottom-end">
            <CDropdownToggle caret={false}>
              {colorMode === 'dark' ? (
                <CIcon icon={cilMoon} size="lg" />
              ) : colorMode === 'auto' ? (
                <CIcon icon={cilContrast} size="lg" />
              ) : (
                <CIcon icon={cilSun} size="lg" />
              )}
            </CDropdownToggle>
            <CDropdownMenu>
              <CDropdownItem
                active={colorMode === 'light'}
                className="d-flex align-items-center"
                as="button"
                type="button"
                onClick={() => setColorMode('light')}
              >
                <CIcon className="me-2" icon={cilSun} size="lg" /> Light
              </CDropdownItem>
              <CDropdownItem
                active={colorMode === 'dark'}
                className="d-flex align-items-center"
                as="button"
                type="button"
                onClick={() => setColorMode('dark')}
              >
                <CIcon className="me-2" icon={cilMoon} size="lg" /> Dark
              </CDropdownItem>
              <CDropdownItem
                active={colorMode === 'auto'}
                className="d-flex align-items-center"
                as="button"
                type="button"
                onClick={() => setColorMode('auto')}
              >
                <CIcon className="me-2" icon={cilContrast} size="lg" /> Auto
              </CDropdownItem>
            </CDropdownMenu>
          </CDropdown>
          <li className="nav-item py-1">
            <div className="vr h-100 mx-2 text-body text-opacity-75"></div>
          </li>
          <AppHeaderDropdown />
        </CHeaderNav>
      </CContainer>
      <CContainer className="px-4" fluid>
        <AppBreadcrumb />
      </CContainer>
    </CHeader>
  )
}

export default AppHeader

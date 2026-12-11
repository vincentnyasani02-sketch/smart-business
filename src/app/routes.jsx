import React from 'react'

const Dashboard = React.lazy(() => import('../features/dashboard/Dashboard'))
const PointOfSale = React.lazy(() => import('../features/pos/PointOfSale'))
const Inventory = React.lazy(() => import('../features/inventory/Inventory'))
const Categories = React.lazy(() => import('../features/inventory/Categories'))
const StockMovements = React.lazy(() => import('../features/inventory/StockMovements'))
const Suppliers = React.lazy(() => import('../features/inventory/Suppliers'))
const Sales = React.lazy(() => import('../features/sales/Sales'))
const Invoices = React.lazy(() => import('../features/sales/Invoices'))
const Payments = React.lazy(() => import('../features/payments/Payments'))
const Customers = React.lazy(() => import('../features/customers/Customers'))
const Expenses = React.lazy(() => import('../features/expenses/Expenses'))
const Documents = React.lazy(() => import('../features/documents/Documents'))
const Reports = React.lazy(() => import('../features/reports/Reports'))
const Notifications = React.lazy(() => import('../features/notifications/Notifications'))
const Shops = React.lazy(() => import('../features/shops/Shops'))
const Users = React.lazy(() => import('../features/users/Users'))
const WorkerPerformance = React.lazy(() => import('../features/users/WorkerPerformance'))
const Settings = React.lazy(() => import('../features/settings/Settings'))
const Logout = React.lazy(() => import('../features/session/Logout'))

export const routes = [
  { path: '/', exact: true, name: 'Home' },
  { path: '/dashboard', name: 'Dashboard', element: Dashboard, roles: ['ADMIN', 'MANAGER'] },
  { path: '/pos', name: 'Point of Sale', element: PointOfSale, roles: ['ADMIN', 'MANAGER', 'CASHIER'] },
  { path: '/inventory', name: 'Inventory', element: Inventory, roles: ['ADMIN', 'MANAGER', 'GOODS_RECEIVER'] },
  { path: '/categories', name: 'Categories', element: Categories, roles: ['ADMIN', 'MANAGER'] },
  { path: '/stock-movements', name: 'Stock Movements', element: StockMovements, roles: ['ADMIN', 'MANAGER', 'GOODS_RECEIVER'] },
  { path: '/suppliers', name: 'Goods Receiving & Orders', element: Suppliers, roles: ['ADMIN', 'MANAGER', 'GOODS_RECEIVER'] },
  { path: '/sales', name: 'Sales', element: Sales, roles: ['ADMIN', 'MANAGER'] },
  { path: '/invoices', name: 'Invoices', element: Invoices, roles: ['ADMIN', 'MANAGER'] },
  { path: '/payments', name: 'M-Pesa Payments', element: Payments, roles: ['ADMIN', 'MANAGER'] },
  { path: '/customers', name: 'Customers', element: Customers, roles: ['ADMIN', 'MANAGER'] },
  { path: '/expenses', name: 'Expenses', element: Expenses, roles: ['ADMIN', 'MANAGER'] },
  { path: '/documents', name: 'Documents & Licenses', element: Documents, roles: ['ADMIN', 'MANAGER', 'GOODS_RECEIVER'] },
  { path: '/reports', name: 'Reports', element: Reports, roles: ['ADMIN', 'MANAGER'] },
  { path: '/notifications', name: 'Notifications', element: Notifications, roles: ['ADMIN', 'MANAGER'] },
  { path: '/shops', name: 'Shops & Branches', element: Shops, roles: ['ADMIN'] },
  { path: '/users', name: 'Users', element: Users, roles: ['ADMIN'] },
  { path: '/worker-performance', name: 'Worker Performance', element: WorkerPerformance, roles: ['ADMIN', 'MANAGER'] },
  { path: '/settings', name: 'Settings', element: Settings, roles: ['ADMIN'] },
  { path: '/logout', name: 'Logout', element: Logout },
]

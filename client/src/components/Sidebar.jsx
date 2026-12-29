import { useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  FiHome,
  FiDollarSign,
  FiCreditCard,
  FiSettings,
  FiLogOut,
  FiCalendar,
  FiTrendingDown,
  FiPercent,
  FiPieChart,
  FiX,
} from 'react-icons/fi';
import { RiExchangeDollarLine } from 'react-icons/ri';
import { BsGraphUp } from 'react-icons/bs';
import { useAuth } from '../hooks/useAuth';

const SWIPE_CLOSE_DISTANCE = 70;
const SWIPE_VELOCITY_DISTANCE = 30;
const SWIPE_VELOCITY_THRESHOLD = -0.35;

/**
 * Theme-aware navigation sidebar supporting desktop icon-rail collapse and swipeable mobile drawer.
 */
const Sidebar = ({ isDesktop, isCollapsed, isMobileOpen, onCloseMobile, onRequestLogout }) => {
  const location = useLocation();
  const { user } = useAuth();

  const touchStartXRef = useRef(null);
  const touchStartYRef = useRef(null);
  const touchStartTimeRef = useRef(0);
  const dragOffsetRef = useRef(0);
  const isSwipingRef = useRef(false);
  const [dragOffset, setDragOffset] = useState(null);

  const navItems = [
    { section: 'Overview' },
    { icon: <FiHome size={20} />, label: 'Dashboard', path: '/dashboard' },
    { icon: <FiDollarSign size={20} />, label: 'Income', path: '/income' },
    { icon: <RiExchangeDollarLine size={20} />, label: 'Expenses', path: '/expenses' },
    { icon: <FiCreditCard size={20} />, label: 'Transactions', path: '/transactions' },
    { icon: <BsGraphUp size={19} />, label: 'Reports', path: '/reports' },
    { section: 'Tools' },
    { icon: <FiPercent size={20} />, label: 'Salary Calc', path: '/salary-calculator' },
    { icon: <FiCalendar size={20} />, label: 'Subscriptions', path: '/subscriptions' },
    { icon: <FiTrendingDown size={20} />, label: 'Debt Tracker', path: '/debts' },
    { section: 'Account' },
    { icon: <FiSettings size={20} />, label: 'Settings', path: '/settings' },
  ];

  const handleLogout = () => {
    onCloseMobile?.();
    onRequestLogout?.();
  };

  const resetSwipe = () => {
    touchStartXRef.current = null;
    touchStartYRef.current = null;
    touchStartTimeRef.current = 0;
    dragOffsetRef.current = 0;
    isSwipingRef.current = false;
    setDragOffset(null);
  };

  const handleTouchStart = (e) => {
    if (isDesktop || !isMobileOpen || e.touches.length !== 1) return;
    const touch = e.touches[0];
    touchStartXRef.current = touch.clientX;
    touchStartYRef.current = touch.clientY;
    touchStartTimeRef.current = Date.now();
    isSwipingRef.current = false;
  };

  const handleTouchMove = (e) => {
    if (isDesktop || !isMobileOpen || touchStartXRef.current === null || e.touches.length !== 1) {
      return;
    }

    const touch = e.touches[0];
    const deltaX = touch.clientX - touchStartXRef.current;
    const deltaY = touch.clientY - touchStartYRef.current;

    if (!isSwipingRef.current) {
      if (Math.abs(deltaY) > 10 && Math.abs(deltaY) >= Math.abs(deltaX)) {
        resetSwipe();
        return;
      }
      if (deltaX < -10 && Math.abs(deltaX) > Math.abs(deltaY) * 1.2) {
        isSwipingRef.current = true;
      } else {
        return;
      }
    }

    const offset = Math.min(0, deltaX);
    dragOffsetRef.current = offset;
    setDragOffset(offset);
  };

  const handleTouchEnd = () => {
    if (isDesktop || !isMobileOpen || !isSwipingRef.current) {
      resetSwipe();
      return;
    }

    const offset = dragOffsetRef.current;
    const elapsed = Math.max(Date.now() - touchStartTimeRef.current, 1);
    const velocity = offset / elapsed;
    const shouldClose =
      offset < -SWIPE_CLOSE_DISTANCE ||
      (offset < -SWIPE_VELOCITY_DISTANCE && velocity < SWIPE_VELOCITY_THRESHOLD);

    resetSwipe();
    if (shouldClose) {
      onCloseMobile?.();
    }
  };

  const userInitial = user?.name ? user.name.charAt(0).toUpperCase() : 'U';

  const sidebarClasses = [
    'sidebar',
    isCollapsed ? 'collapsed' : '',
    isMobileOpen ? 'mobile-open' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const dragStyle =
    !isDesktop && isMobileOpen && dragOffset !== null
      ? { transform: `translateX(${dragOffset}px)`, transition: 'none' }
      : undefined;

  return (
    <aside
      className={sidebarClasses}
      style={dragStyle}
      aria-label="Main navigation"
      aria-hidden={!isDesktop && !isMobileOpen ? true : undefined}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={resetSwipe}
    >
      <div className="sidebar-header">
        <Link
          to="/dashboard"
          className="sidebar-brand"
          onClick={() => !isDesktop && onCloseMobile?.()}
          title="ByteBudget"
        >
          <span className="sidebar-brand-mark" aria-hidden="true">
            <FiPieChart size={18} color="#ffffff" />
          </span>
          {!isCollapsed && <span className="sidebar-brand-text">ByteBudget</span>}
        </Link>

        {!isDesktop && (
          <button
            type="button"
            className="sidebar-close-btn"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            title="Close menu"
          >
            <FiX size={20} />
          </button>
        )}
      </div>

      <nav className="sidebar-nav">
        <ul className="sidebar-menu">
          {navItems.map((item, index) => {
            if (item.section) {
              if (isCollapsed) {
                return index === 0 ? null : (
                  <li key={`divider-${item.section}`} className="sidebar-divider" />
                );
              }
              return (
                <li key={`section-${item.section}`} className="sidebar-section-label">
                  {item.section}
                </li>
              );
            }

            const isActive =
              location.pathname === item.path ||
              (item.path !== '/dashboard' && location.pathname.startsWith(item.path));

            return (
              <li key={item.path} className="sidebar-item">
                <Link
                  to={item.path}
                  onClick={() => !isDesktop && onCloseMobile?.()}
                  className={`sidebar-link ${isActive ? 'sidebar-link-active' : ''}`}
                  title={isCollapsed ? item.label : undefined}
                  aria-label={item.label}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <span className="sidebar-link-icon">{item.icon}</span>
                  <span className="sidebar-link-label">{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="sidebar-footer">
        {!isCollapsed && (
          <div className="user-info">
            <div className="avatar-circle">{userInitial}</div>
            <div className="user-details">
              <p className="user-name">{user?.name || 'User'}</p>
              <p className="user-email">{user?.email || 'user@example.com'}</p>
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={handleLogout}
          className="sidebar-logout-btn"
          title="Sign out"
          aria-label="Sign out"
        >
          <FiLogOut size={19} />
        </button>
      </div>
    </aside>
  );
};

export default Sidebar;

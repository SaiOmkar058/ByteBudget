import { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import {
  FiSearch,
  FiMenu,
  FiSidebar,
  FiChevronDown,
  FiSun,
  FiMoon,
  FiSettings,
  FiLogOut,
  FiUser,
} from 'react-icons/fi';
import { useAuth } from '../hooks/useAuth';

const PAGE_TITLES = [
  { prefix: '/dashboard', title: 'Dashboard' },
  { prefix: '/transactions', title: 'Transactions' },
  { prefix: '/expenses/add', title: 'Add Expense' },
  { prefix: '/expenses', title: 'Expenses' },
  { prefix: '/income/add', title: 'Add Income' },
  { prefix: '/income', title: 'Income' },
  { prefix: '/reports', title: 'Reports' },
  { prefix: '/salary-calculator', title: 'Salary Calculator' },
  { prefix: '/subscriptions', title: 'Subscriptions' },
  { prefix: '/debts', title: 'Debt & EMI Tracker' },
  { prefix: '/settings', title: 'Settings' },
];

function getPageTitle(pathname) {
  const match = PAGE_TITLES.find((entry) => pathname.startsWith(entry.prefix));
  return match ? match.title : 'ByteBudget';
}

/**
 * Integrated sticky header bar with sidebar/drawer toggle, search, theme switch, and account menu.
 */
const TopBar = ({
  isDesktop,
  isSidebarCollapsed,
  isMobileMenuOpen,
  onToggleSidebar,
  onRequestLogout,
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, updatePreferences } = useAuth();

  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const profileTriggerRef = useRef(null);
  const [theme, setTheme] = useState(
    user?.preferences?.theme || localStorage.getItem('theme') || 'light'
  );

  useEffect(() => {
    if (user?.preferences?.theme) {
      setTheme(user.preferences.theme);
    }
  }, [user]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.body.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (!isProfileOpen) return;

    const handleOutsideClick = (event) => {
      if (!event.target.closest('.profile-dropdown-wrapper')) {
        setIsProfileOpen(false);
      }
    };

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsProfileOpen(false);
        profileTriggerRef.current?.focus();
      }
    };

    document.addEventListener('click', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('click', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isProfileOpen]);

  const toggleTheme = () => {
    const nextTheme = theme === 'light' ? 'dark' : 'light';
    setTheme(nextTheme);
    localStorage.setItem('theme', nextTheme);
    if (updatePreferences) {
      updatePreferences({ theme: nextTheme }).catch(() => {});
    }
  };

  const handleSearch = (e) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      navigate(`/transactions?search=${encodeURIComponent(searchQuery.trim())}`);
    }
  };

  const handleLogout = () => {
    setIsProfileOpen(false);
    onRequestLogout?.();
  };

  const userInitial = user?.name ? user.name.charAt(0).toUpperCase() : 'U';
  const toggleLabel = isDesktop
    ? isSidebarCollapsed
      ? 'Expand sidebar'
      : 'Collapse sidebar'
    : 'Open navigation menu';

  return (
    <header className="top-bar">
      <div className="topbar-left">
        <button
          type="button"
          onClick={onToggleSidebar}
          className="sidebar-toggle-btn"
          title={toggleLabel}
          aria-label={toggleLabel}
          aria-expanded={isDesktop ? !isSidebarCollapsed : isMobileMenuOpen}
        >
          {isDesktop ? <FiSidebar size={20} /> : <FiMenu size={21} />}
        </button>
        <h1 className="topbar-title">{getPageTitle(location.pathname)}</h1>
      </div>

      <div className="topbar-right">
        <form onSubmit={handleSearch} className="topbar-search-form" role="search">
          <div className="search-input-wrapper">
            <FiSearch className="search-icon-svg" size={17} aria-hidden="true" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="topbar-search-input"
              placeholder="Search transactions..."
              aria-label="Global transaction search"
            />
          </div>
        </form>

        <button
          type="button"
          onClick={toggleTheme}
          className="topbar-action-btn"
          title={`Switch to ${theme === 'light' ? 'Dark' : 'Light'} Mode`}
          aria-label={`Switch to ${theme === 'light' ? 'Dark' : 'Light'} Mode`}
        >
          {theme === 'light' ? <FiMoon size={19} /> : <FiSun size={19} />}
        </button>

        <div className="profile-dropdown-wrapper">
          <button
            type="button"
            ref={profileTriggerRef}
            className="profile-trigger"
            onClick={() => setIsProfileOpen((prev) => !prev)}
            aria-label="Account menu"
            aria-haspopup="menu"
            aria-expanded={isProfileOpen}
          >
            <div className="profile-avatar">{userInitial}</div>
            <span className="profile-name">{user?.name?.split(' ')[0] || 'User'}</span>
            <FiChevronDown
              size={16}
              className="dropdown-chevron"
              style={{ transform: isProfileOpen ? 'rotate(180deg)' : 'none' }}
              aria-hidden="true"
            />
          </button>

          {isProfileOpen && (
            <div className="profile-dropdown-menu" role="menu">
              <Link
                to="/settings?tab=profile"
                className="dropdown-item"
                role="menuitem"
                onClick={() => setIsProfileOpen(false)}
              >
                <FiUser size={17} />
                <span>Profile settings</span>
              </Link>
              <Link
                to="/settings?tab=budget"
                className="dropdown-item"
                role="menuitem"
                onClick={() => setIsProfileOpen(false)}
              >
                <FiSettings size={17} />
                <span>Budget settings</span>
              </Link>
              <div className="dropdown-divider" />
              <button
                type="button"
                onClick={handleLogout}
                className="dropdown-item danger"
                role="menuitem"
              >
                <FiLogOut size={17} />
                <span>Sign out</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};

export default TopBar;

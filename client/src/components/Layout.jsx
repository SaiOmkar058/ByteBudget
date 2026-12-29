import { useState, useEffect, useCallback } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import Sidebar from './Sidebar';
import TopBar from './TopBar';
import { ConfirmModal } from './Common';
import { useAuth } from '../hooks/useAuth';

const DESKTOP_BREAKPOINT = 1024;
const SIDEBAR_STORAGE_KEY = 'bb_sidebar_collapsed';

/**
 * Main authenticated app shell managing desktop collapsible rail, mobile drawer, and sign-out modal.
 */
const Layout = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { logout } = useAuth();

  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= DESKTOP_BREAKPOINT : true
  );

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    if (typeof window === 'undefined') return false;
    const saved = localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (saved !== null) return saved === 'true';
    return window.innerWidth < 1200;
  });

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isLogoutModalOpen, setIsLogoutModalOpen] = useState(false);

  // Update desktop/mobile mode only when crossing the breakpoint
  useEffect(() => {
    const handleResize = () => {
      const nextDesktop = window.innerWidth >= DESKTOP_BREAKPOINT;
      setIsDesktop((prevDesktop) => {
        if (prevDesktop !== nextDesktop && nextDesktop) {
          setIsMobileMenuOpen(false);
        }
        return nextDesktop;
      });
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Close mobile drawer automatically after navigation
  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [location.pathname, location.search]);

  // Support Escape key and prevent background scroll while mobile drawer is open
  useEffect(() => {
    if (isDesktop || !isMobileMenuOpen) return;

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsMobileMenuOpen(false);
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isDesktop, isMobileMenuOpen]);

  const handleToggleSidebar = useCallback(() => {
    if (isDesktop) {
      setIsSidebarCollapsed((prev) => {
        const next = !prev;
        localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
        return next;
      });
    } else {
      setIsMobileMenuOpen((prev) => !prev);
    }
  }, [isDesktop]);

  const closeMobileMenu = useCallback(() => {
    setIsMobileMenuOpen(false);
  }, []);

  const handleRequestLogout = useCallback(() => {
    setIsMobileMenuOpen(false);
    setIsLogoutModalOpen(true);
  }, []);

  const handleCancelLogout = useCallback(() => {
    setIsLogoutModalOpen(false);
  }, []);

  const handleConfirmLogout = useCallback(() => {
    setIsLogoutModalOpen(false);
    logout();
    navigate('/login');
  }, [logout, navigate]);

  return (
    <div className="app-layout">
      <a href="#main-content" className="bb-skip-link">
        Skip to main content
      </a>

      {!isDesktop && isMobileMenuOpen && (
        <div
          className="sidebar-backdrop"
          onClick={closeMobileMenu}
          aria-hidden="true"
        />
      )}

      <Sidebar
        isDesktop={isDesktop}
        isCollapsed={isDesktop && isSidebarCollapsed}
        isMobileOpen={!isDesktop && isMobileMenuOpen}
        onCloseMobile={closeMobileMenu}
        onRequestLogout={handleRequestLogout}
      />

      <div className={`main-content ${isDesktop && isSidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
        <TopBar
          isDesktop={isDesktop}
          isSidebarCollapsed={isSidebarCollapsed}
          isMobileMenuOpen={isMobileMenuOpen}
          onToggleSidebar={handleToggleSidebar}
          onRequestLogout={handleRequestLogout}
        />
        <main id="main-content" className="app-content" tabIndex={-1}>
          <Outlet />
        </main>
      </div>

      <ConfirmModal
        isOpen={isLogoutModalOpen}
        title="Sign Out"
        message="Are you sure you want to sign out of ByteBudget? You will need to sign in again to access your account."
        confirmLabel="Sign Out"
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={handleConfirmLogout}
        onCancel={handleCancelLogout}
      />
    </div>
  );
};

export default Layout;

/**
 * Shared compact page header with title, optional badge, subtitle, and actions.
 */
const PageHeader = ({ title, subtitle, badge = null, actions = null }) => {
  return (
    <div className="bb-page-header">
      <div>
        <div className="bb-page-title-row">
          <h2 className="bb-page-title">{title}</h2>
          {badge}
        </div>
        {subtitle && <p className="bb-page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="bb-page-actions">{actions}</div>}
    </div>
  );
};

export default PageHeader;

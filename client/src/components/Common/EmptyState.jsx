import { FiInbox } from 'react-icons/fi';

/**
 * Consistent empty state block with optional primary action.
 */
const EmptyState = ({
  icon = <FiInbox size={24} aria-hidden="true" />,
  title,
  description,
  action = null,
}) => {
  return (
    <div className="bb-empty-state">
      <div className="bb-empty-icon" aria-hidden="true">
        {icon}
      </div>
      {title && <h3 className="bb-empty-title">{title}</h3>}
      {description && <p className="bb-empty-description">{description}</p>}
      {action && <div className="bb-empty-action">{action}</div>}
    </div>
  );
};

export default EmptyState;

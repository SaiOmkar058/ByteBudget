/**
 * Consistent loading spinner for inline and full-screen states.
 */
const LoadingState = ({ message = 'Loading...', fullScreen = false }) => {
  return (
    <div
      className={`bb-loading ${fullScreen ? 'bb-loading-fullscreen' : ''}`}
      role="status"
      aria-live="polite"
    >
      <span className="bb-spinner" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
};

export default LoadingState;

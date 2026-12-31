interface ErrorStateProps {
  title?: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function ErrorState({
  title = 'Something went wrong',
  message = 'The page could not be loaded. Please try again.',
  actionLabel,
  onAction,
}: ErrorStateProps) {
  return (
    <div className="state state--error" role="alert">
      <h2>{title}</h2>
      <p>{message}</p>
      {onAction ? (
        <button type="button" className="button button--ghost" onClick={onAction}>
          {actionLabel ?? 'Try again'}
        </button>
      ) : null}
    </div>
  );
}

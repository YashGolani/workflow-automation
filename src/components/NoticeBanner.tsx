import type { NoticeState } from "../utils";

export function NoticeBanner({
  notice,
  onDismiss,
}: {
  notice: NoticeState;
  onDismiss: () => void;
}) {
  return (
    <div
      className={`notice notice-${notice.type}`}
      role={notice.type === "error" ? "alert" : "status"}
    >
      <div className="notice-content">
        <strong>{notice.title}</strong>
        {notice.details?.length ? (
          <ul>
            {notice.details.map((detail, index) => (
              <li key={`${index}-${detail}`}>{detail}</li>
            ))}
          </ul>
        ) : null}
      </div>
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={onDismiss}
      >
        ×
      </button>
    </div>
  );
}

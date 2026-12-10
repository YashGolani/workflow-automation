import { memo } from "react";

export const StatusBadge = memo(function StatusBadge({
  value,
}: {
  value?: string | null;
}) {
  const status = value || "not run";
  return (
    <span className={`status status-${status.replaceAll(" ", "-")}`}>
      {status}
    </span>
  );
});

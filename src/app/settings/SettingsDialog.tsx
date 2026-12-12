// Placeholder until the dialog lands.
import { Dialog } from "../../ui/Dialog";

export function SettingsDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  return (
    <Dialog open={open} title="Model key" onClose={onClose}>
      <p>Settings</p>
    </Dialog>
  );
}

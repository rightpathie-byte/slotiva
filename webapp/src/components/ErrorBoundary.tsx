// Last line of defence (05-design §8: never an empty white screen): any render error → E18 + «Оновити».
import { CloudOff } from "lucide-react";
import { Component, type ReactNode } from "react";
import { resetDraft } from "../lib/draft";
import { t } from "../texts";
import { EmptyState } from "./EmptyState";

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="pt-safe">
        <EmptyState
          icon={CloudOff}
          text={t("e.server")}
          action={{
            label: t("e.refresh"),
            onClick: () => {
              resetDraft(); // do not land on the same broken step again
              location.hash = "#/";
              location.reload();
            },
          }}
        />
      </main>
    );
  }
}

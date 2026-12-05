import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./app/App"
import { PageFailureBoundary } from "./app/PageFailure"
import "./styles/globals.css"

const container = document.getElementById("root")
if (container === null) {
  throw new Error("The root element is missing from index.html.")
}

createRoot(container).render(
  <StrictMode>
    <PageFailureBoundary
      reload={() => window.location.reload()}
      closeWorkspace={() => window.napkid.workspace.close()}
      report={(failure) => window.napkid.app.reportPageFailure(failure)}
    >
      <App api={window.napkid} />
    </PageFailureBoundary>
  </StrictMode>,
)

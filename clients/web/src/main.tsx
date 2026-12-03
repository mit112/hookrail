import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App";
import "./index.css";

const qc = new QueryClient();

function render() {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "") || "/"}>
        <QueryClientProvider client={qc}>
          <App />
        </QueryClientProvider>
      </BrowserRouter>
    </StrictMode>
  );
}

// The static demo build answers API calls from a bundled snapshot; the dynamic
// import keeps the snapshot out of the normal build.
if (import.meta.env.VITE_STATIC_DEMO === "1") {
  void import("./demo/staticDemo").then((m) => {
    m.installStaticDemo();
    render();
  });
} else {
  render();
}

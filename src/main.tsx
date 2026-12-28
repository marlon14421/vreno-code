/**
 * Browser entry point. Mounts the app and loads saved chats and providers.
 */

import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import "@/index.css"
import { App } from "@/app"
import { ThemeProvider } from "@/components/theme-provider"
import { Toaster } from "@/components/ui/toast"
import { TooltipProvider } from "@/components/ui/tooltip"
import { isLinux } from "@/lib/platform"
import { useApp } from "@/lib/store"

// WebKitGTK renders Linux windows and is slow with some effects; index.css turns them off.
if (isLinux) document.documentElement.dataset.platform = "linux"

void useApp.getState().start()

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider defaultTheme="dark">
      <TooltipProvider>
        <Toaster>
          <App />
        </Toaster>
      </TooltipProvider>
    </ThemeProvider>
  </StrictMode>
)

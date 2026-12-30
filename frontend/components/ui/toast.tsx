"use client"

import * as React from "react"
import { Toast } from "@base-ui/react/toast"
import { XIcon } from "lucide-react"

const useToast = Toast.useToastManager

function ToastProvider({ children }: { children: React.ReactNode }) {
  return (
    <Toast.Provider>
      {children}
      <Toast.Portal>
        <Toast.Viewport
          data-slot="toast-viewport"
          className="fixed inset-x-4 top-4 z-50 flex flex-col gap-2 sm:left-auto sm:w-80"
        >
          <ToastList />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  )
}

function ToastList() {
  const { toasts } = useToast()

  return toasts.map((toast) => (
    <Toast.Root
      key={toast.id}
      toast={toast}
      swipeDirection={["up", "right"]}
      data-slot="toast"
      className="bg-popover text-popover-foreground data-[type=error]:border-destructive rounded-lg border p-4 shadow-lg transition-all duration-200 data-ending-style:opacity-0 data-limited:hidden data-starting-style:-translate-y-2 data-starting-style:opacity-0"
    >
      <Toast.Content className="flex items-start justify-between gap-3">
        <Toast.Title className="text-sm font-medium" />
        <Toast.Close
          aria-label="Dismiss"
          className="text-muted-foreground hover:text-foreground transition-colors"
        >
          <XIcon className="size-4" />
        </Toast.Close>
      </Toast.Content>
    </Toast.Root>
  ))
}

export { ToastProvider, useToast }

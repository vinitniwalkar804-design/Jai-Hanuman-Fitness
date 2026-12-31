export const env = {
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? '',
  socketUrl: import.meta.env.VITE_SOCKET_URL ?? '',
  socketPath: import.meta.env.VITE_SOCKET_PATH ?? '/socket.io',
  appName: import.meta.env.VITE_APP_NAME ?? 'Jai Hanuman Fitness',
  enableMocks: import.meta.env.VITE_ENABLE_MOCKS === 'true',
} as const;

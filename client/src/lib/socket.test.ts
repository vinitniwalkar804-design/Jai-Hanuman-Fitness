import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createChatSocket } from './socket';

const state = vi.hoisted(() => ({
  socket: {
    connected: false,
    auth: null as unknown,
    io: { on: vi.fn() },
    on: vi.fn(),
    off: vi.fn(),
    emit: vi.fn(),
    connect: vi.fn(),
    disconnect: vi.fn(),
  },
}));

vi.mock('socket.io-client', () => ({
  io: () => state.socket,
}));

describe('chat socket lifecycle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.socket.connected = false;
    state.socket.auth = null;
  });

  it('refreshes auth on reconnect without incrementing the connection refcount', () => {
    let token = 'token-1';
    const client = createChatSocket({
      url: 'http://localhost:5000',
      path: '/socket.io',
      getToken: () => token,
    });

    client.connect();
    expect(state.socket.connect).toHaveBeenCalledTimes(1);
    expect(state.socket.auth).toEqual({ token: 'token-1' });

    state.socket.connected = false;
    token = 'token-2';
    client.reconnect();
    state.socket.connected = true;
    expect(state.socket.connect).toHaveBeenCalledTimes(2);
    expect(state.socket.auth).toEqual({ token: 'token-2' });

    client.disconnect();
    expect(state.socket.disconnect).toHaveBeenCalledTimes(1);
  });

  it('does not open a new connection when already connected', () => {
    const client = createChatSocket({
      url: 'http://localhost:5000',
      path: '/socket.io',
      getToken: () => 'token-1',
    });

    client.connect();
    state.socket.connected = true;
    client.reconnect();

    expect(state.socket.connect).toHaveBeenCalledTimes(1);
  });
});

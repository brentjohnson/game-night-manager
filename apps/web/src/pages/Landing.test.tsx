import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Landing } from './Landing';

const loginWithRedirect = vi.fn();
vi.mock('@auth0/auth0-react', () => ({ useAuth0: () => ({ loginWithRedirect }) }));

describe('Landing', () => {
  it('starts the Auth0 sign-in when the button is pressed', () => {
    render(<Landing />);
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    expect(loginWithRedirect).toHaveBeenCalledOnce();
  });
});

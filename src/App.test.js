import { render, screen } from '@testing-library/react';
import App from './App';

jest.mock('./contexts/AuthContext', () => ({ AuthProvider: ({children}) => children, useAuth: () => ({}) }));
jest.mock('./contexts/RideContext', () => ({ RideProvider: ({children}) => children }));
jest.mock('./contexts/DriverOnboardingContext', () => ({ DriverOnboardingProvider: ({children}) => children }));
jest.mock('./services/authService', () => ({ isAdmin: () => false }));
jest.mock('./layouts/MainLayout', () => require('react-router-dom').Outlet);

test.each([
  ['/compare', '/about', /one fair ride at a time/i],
  ['/press', '/contact', /contact anyryde/i],
])('redirects the legacy %s route to %s', async (start, destination, heading) => {
  window.history.replaceState({}, '', start);
  render(<App />);
  expect(await screen.findByRole('heading', {level: 1, name: heading})).toBeInTheDocument();
  expect(window.location.pathname).toBe(destination);
});

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * 
 * Secure Authentication Library
 * Implements JWT-based authentication with httpOnly cookies
 */

import { User } from '../types/erp';
import { getApiBaseUrl, getSubdomainInfo } from './subdomain';
import { parseApiError, extractErrorMessage } from './apiError';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

export interface AuthResponse {
  success: boolean;
  user?: User;
  error?: string;
  requiresMFA?: boolean;
  forcePasswordChange?: boolean;
  sessionTimeoutMinutes?: number;
}

let lastServerSessionTimeoutMinutes: number | undefined;

export function getLastServerSessionTimeoutMinutes(): number | undefined {
  return lastServerSessionTimeoutMinutes;
}

/**
 * Login with email and password
 * Stores tokens in httpOnly cookies via server endpoint
 */
export const login = async (
  email: string, 
  password: string
): Promise<AuthResponse> => {
  try {
    const apiBase = getApiBaseUrl();
    const response = await fetch(`${apiBase}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'include', // Important: sends cookies
      body: JSON.stringify({ email, password }),
    });

    if (!response.ok) {
      const parsed = await parseApiError(response, 'Authentication failed');
      return {
        success: false,
        error: parsed.message,
      };
    }

    const data = await response.json();
    if (typeof data.sessionTimeoutMinutes === 'number' && data.sessionTimeoutMinutes > 0) {
      lastServerSessionTimeoutMinutes = data.sessionTimeoutMinutes;
    }

    // Tokens are stored in httpOnly cookies by the server
    // We only store non-sensitive user data in memory
    return {
      success: true,
      user: data.user,
      requiresMFA: data.requiresMFA,
      forcePasswordChange: data.forcePasswordChange,
      sessionTimeoutMinutes: data.sessionTimeoutMinutes,
    };
  } catch (error) {
    console.error('Login error:', error);
    return {
      success: false,
      error: extractErrorMessage(error, 'Unable to reach the authentication server. Please try again.'),
    };
  }
};

/**
 * Logout and clear session
 */
export const logout = async (reason: 'manual' | 'timeout' = 'manual'): Promise<void> => {
  try {
    const apiBase = getApiBaseUrl();
    await fetch(`${apiBase}/api/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      keepalive: true,
      body: JSON.stringify({ reason }),
    });
  } catch (error) {
    console.error('Logout error:', error);
  }
};

/**
 * Refresh access token using refresh token
 * Called automatically when access token expires
 */
export const refreshAccessToken = async (): Promise<boolean> => {
  try {
    const apiBase = getApiBaseUrl();
    const response = await fetch(`${apiBase}/api/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    });

    if (!response.ok) {
      return false;
    }

    // New access token is set in httpOnly cookie
    return true;
  } catch (error) {
    console.error('Token refresh error:', error);
    return false;
  }
};

/**
 * Verify current session is valid and capture server-configured timeout.
 */
export const verifySessionDetails = async (): Promise<{ user: User | null; sessionTimeoutMinutes?: number }> => {
  try {
    const apiBase = getApiBaseUrl();
    const response = await fetch(`${apiBase}/api/auth/verify`, {
      method: 'GET',
      credentials: 'include',
    });

    if (!response.ok) {
      return { user: null };
    }

    const data = await response.json();
    if (typeof data.sessionTimeoutMinutes === 'number' && data.sessionTimeoutMinutes > 0) {
      lastServerSessionTimeoutMinutes = data.sessionTimeoutMinutes;
    }
    return {
      user: data.user || null,
      sessionTimeoutMinutes: data.sessionTimeoutMinutes,
    };
  } catch (error) {
    console.error('Session verification error:', error);
    return { user: null };
  }
};

/**
 * Verify current session is valid
 */
export const verifySession = async (): Promise<User | null> => {
  const { user } = await verifySessionDetails();
  return user;
};

/**
 * Verify MFA code
 */
export const verifyMFA = async (code: string): Promise<AuthResponse> => {
  try {
    const apiBase = getApiBaseUrl();
    const response = await fetch(`${apiBase}/api/auth/verify-mfa`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({ code }),
    });

    if (!response.ok) {
      const parsed = await parseApiError(response, 'MFA verification failed');
      return {
        success: false,
        error: parsed.message,
      };
    }

    const data = await response.json();

    return {
      success: true,
      user: data.user,
    };
  } catch (error) {
    console.error('MFA verification error:', error);
    return {
      success: false,
      error: extractErrorMessage(error, 'Unable to reach the server. Please try again.'),
    };
  }
};

/**
 * Change password
 */
export const changePassword = async (
  currentPassword: string,
  newPassword: string
): Promise<{ success: boolean; error?: string }> => {
  try {
    const apiBase = getApiBaseUrl();
    const response = await fetch(`${apiBase}/api/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({ currentPassword, newPassword }),
    });

    if (!response.ok) {
      const parsed = await parseApiError(response, 'Password change failed');
      return {
        success: false,
        error: parsed.message,
      };
    }

    return { success: true };
  } catch (error) {
    console.error('Password change error:', error);
    return {
      success: false,
      error: extractErrorMessage(error, 'Unable to reach the server. Please try again.'),
    };
  }
};

/**
 * Switch active tenant (super-admin only)
 */
export const switchTenant = async (tenantId: string): Promise<boolean> => {
  try {
    const apiBase = getApiBaseUrl();
    const response = await fetch(`${apiBase}/api/auth/switch-tenant`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({ tenantId }),
    });

    if (!response.ok) {
      const parsed = await parseApiError(response, 'Failed to switch tenant');
      throw new Error(parsed.message);
    }

    return true;
  } catch (error) {
    console.error('Tenant switch error:', error);
    return false;
  }
};

/**
 * Request password reset
 */
export const requestPasswordReset = async (
  email: string
): Promise<{ success: boolean; error?: string }> => {
  try {
    const apiBase = getApiBaseUrl();
    const response = await fetch(`${apiBase}/api/auth/request-reset`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email }),
    });

    if (!response.ok) {
      const parsed = await parseApiError(response, 'Reset request failed');
      return {
        success: false,
        error: parsed.message,
      };
    }

    return { success: true };
  } catch (error) {
    console.error('Password reset request error:', error);
    return {
      success: false,
      error: extractErrorMessage(error, 'Unable to reach the server. Please try again.'),
    };
  }
};

/**
 * Staff forgot-password — notifies the tenant's admins, who issue a
 * temporary password from the Admin portal.
 */
export const forgotPassword = async (
  identifier: string
): Promise<{ success: boolean; error?: string; message?: string }> => {
  try {
    const apiBase = getApiBaseUrl();
    const response = await fetch(`${apiBase}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier }),
    });
    if (!response.ok) {
      const parsed = await parseApiError(response, 'Request failed');
      return { success: false, error: parsed.message };
    }
    const data = await response.json();
    return { success: true, message: data.message };
  } catch (error) {
    console.error('Forgot password error:', error);
    return {
      success: false,
      error: extractErrorMessage(error, 'Unable to reach the server. Please try again.'),
    };
  }
};

/**
 * Reset password with token
 */
export const resetPassword = async (
  token: string,
  newPassword: string
): Promise<{ success: boolean; error?: string }> => {
  try {
    const apiBase = getApiBaseUrl();
    const response = await fetch(`${apiBase}/api/auth/reset-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ token, newPassword }),
    });

    if (!response.ok) {
      const parsed = await parseApiError(response, 'Password reset failed');
      return {
        success: false,
        error: parsed.message,
      };
    }

    return { success: true };
  } catch (error) {
    console.error('Password reset error:', error);
    return {
      success: false,
      error: extractErrorMessage(error, 'Unable to reach the server. Please try again.'),
    };
  }
};

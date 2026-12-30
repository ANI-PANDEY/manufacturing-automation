import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';

const DEFAULT_OWNER_PERMISSIONS = {
  can_create_bill: true,
  can_edit_bill: true,
  can_delete_bill: true,
  can_edit_stock: true,
  can_receive_payment: true,
  can_view_reports: true,
  can_manage_shipments: true,
  can_manage_staff: true,
  can_manage_billing: true,
};

const DEFAULT_STAFF_PERMISSIONS = {
  can_create_bill: true,
  can_edit_bill: false,
  can_delete_bill: false,
  can_edit_stock: true,
  can_receive_payment: false,
  can_view_reports: false,
  can_manage_shipments: false,
  can_manage_staff: false,
  can_manage_billing: false,
};

export const usePermissions = () => {
  const { user } = useAuth();
  const [activeStaff, setActiveStaff] = useState(() => {
    try {
      const saved = localStorage.getItem('erp_active_staff');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    const syncStaff = () => {
      try {
        const saved = localStorage.getItem('erp_active_staff');
        setActiveStaff(saved ? JSON.parse(saved) : null);
      } catch {
        setActiveStaff(null);
      }
    };
    window.addEventListener('sahajo:staff-switched', syncStaff);
    return () => window.removeEventListener('sahajo:staff-switched', syncStaff);
  }, []);

  const switchToStaff = useCallback((staffObj) => {
    if (staffObj) {
      localStorage.setItem('erp_active_staff', JSON.stringify(staffObj));
      setActiveStaff(staffObj);
    } else {
      localStorage.removeItem('erp_active_staff');
      setActiveStaff(null);
    }
    window.dispatchEvent(new Event('sahajo:staff-switched'));
  }, []);

  const memberRole = String(user?.memberRole || '').toLowerCase();
  const isStaffMember = Boolean(activeStaff) || (memberRole && !['owner', 'admin'].includes(memberRole));
  const isOwnerOrAdmin =
    !isStaffMember &&
    (user?.role === 'super_admin' || user?.role === 'tenant_admin' || user?.role === 'ADMIN');

  const permissions = activeStaff
    ? activeStaff.custom_permissions || DEFAULT_STAFF_PERMISSIONS
    : isOwnerOrAdmin
      ? DEFAULT_OWNER_PERMISSIONS
      : user?.custom_permissions || DEFAULT_STAFF_PERMISSIONS;

  const hasPermission = useCallback(
    (perm) => {
      if (!perm) return true;
      if (isOwnerOrAdmin) return true;
      return Boolean(permissions[perm]);
    },
    [isOwnerOrAdmin, permissions]
  );

  const hasAnyPermission = useCallback(
    (perms = []) => {
      if (!perms || perms.length === 0) return true;
      if (isOwnerOrAdmin) return true;
      return perms.some((p) => Boolean(permissions[p]));
    },
    [isOwnerOrAdmin, permissions]
  );

  return {
    activeStaff,
    activeRole: activeStaff ? activeStaff.role : user?.role || 'tenant_admin',
    activeName: activeStaff ? activeStaff.full_name : user?.name || 'Owner',
    permissions,
    isOwnerOrAdmin,
    hasPermission,
    hasAnyPermission,
    switchToStaff,
  };
};

export const PermissionGate = ({ permission, fallback = null, children }) => {
  const { hasPermission } = usePermissions();
  if (!hasPermission(permission)) return fallback;
  return <>{children}</>;
};

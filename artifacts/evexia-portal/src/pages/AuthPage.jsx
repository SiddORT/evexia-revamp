import AuthLayout from '../components/auth/AuthLayout.jsx';
import LoginForm from '../components/auth/LoginForm.jsx';

export default function AuthPage({ role }) {
  const isAdmin = role.short === 'ADMIN' || role.short === 'MR';
  return (
    <AuthLayout role={role} themed={isAdmin}
      legal={role.short === 'MR' ? 'Sign in with the User ID or email issued by your administrator. Remember me keeps a bounded session cookie; otherwise it lasts for this browser session.' : role.short === 'ADMIN' ? 'Super Admin and explicitly enabled staff can sign in here. Staff use their Email ID or Employee Code and existing password. Remember me keeps a bounded session cookie; otherwise it lasts for this browser session.' : 'This portal is a mock preview: no account is checked or credentials sent. Do not enter a real password.'}>
      <LoginForm role={role} />
    </AuthLayout>
  );
}
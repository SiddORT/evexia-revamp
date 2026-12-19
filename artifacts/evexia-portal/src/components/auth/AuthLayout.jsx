import { ArrowLeft } from 'lucide-react';
import { Link } from 'wouter';
import BrandMark from '../BrandMark.jsx';
import { usePortalHost, portalEntry } from '../../config/portalHost.js';
import { useAdminPreferences } from '../admin/adminPreferences.js';
import '../../entryTheme.css';

// Presentation only: each live portal retains its own authentication boundary.
export default function AuthLayout({ role, children, legal, intro = role.intro, themed = true, className = '' }) {
  const { theme } = useAdminPreferences();
  const hostRole = usePortalHost();
  const home = portalEntry(hostRole);
  return (
    <main className={`auth-page app-shell${themed ? ' entry-theme' : ''}${className ? ` ${className}` : ''}`} data-admin-theme={themed ? theme : undefined}>
      <section className="auth-visual" aria-label={`${role.title} introduction`}>
        <img src={`${import.meta.env.BASE_URL}${role.loginImage.replace(/^\//, '')}`} alt="" style={{ objectPosition: role.loginImagePosition }} />
        <div className="auth-visual__overlay">
          <div className="auth-visual__content">
            <div className="eyebrow">EVEXIA / {role.short}</div>
            <h2>{role.visualTitle}</h2>
            <p>{role.visualCopy}</p>
          </div>
          <div className="auth-visual__note">A considered way into your EVEXIA workspace</div>
        </div>
      </section>
      <section className="auth-panel">
        <div className="auth-form-wrap">
          <Link href={home} aria-label={hostRole ? `${role.title} entry` : 'EVEXIA home'} data-testid="link-form-home"><BrandMark /></Link>
          <h1 data-testid="text-login-title">{role.title}</h1>
          <p className="auth-form-wrap__intro">{intro}</p>
          {children}
          <Link href={home} className="auth-back" data-testid="link-back-portals">
            <ArrowLeft size={15} aria-hidden="true" /> {hostRole ? 'Back to portal entry' : 'Choose a different portal'}
          </Link>
          <p className="auth-legal">{legal}</p>
        </div>
      </section>
    </main>
  );
}

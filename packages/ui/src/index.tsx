'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { cva } from 'class-variance-authority';
import { ArrowDownLeft, ArrowUpRight, Building2, CircleHelp, ClipboardList, Database, Globe2, Layers3, LayoutGrid, Menu, Moon, Plus, Search, Settings2, ShieldCheck, Sun, UserRound, X } from 'lucide-react';
import { direction, translate, type Preferences, type Text } from '@erp/i18n';

const Context = createContext<{
  preferences: Preferences;
  change: (value: Preferences) => void;
} | null>(null);

export function PreferencesProvider({ initial, children }: { initial: Preferences; children: ReactNode }) {
  const [preferences, setPreferences] = useState(initial);
  useEffect(() => {
    document.documentElement.lang = preferences.locale;
    document.documentElement.dir = direction(preferences.locale);
    document.documentElement.dataset.theme = preferences.theme;
  }, [preferences]);

  function change(value: Preferences) {
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = 'erp_locale=' + value.locale + '; Path=/; Max-Age=31536000; SameSite=Lax' + secure;
    document.cookie = 'erp_theme=' + value.theme + '; Path=/; Max-Age=31536000; SameSite=Lax' + secure;
    setPreferences(value);
  }
  return <Context.Provider value={{ preferences, change }}>{children}</Context.Provider>;
}

export function usePreferences() {
  const context = useContext(Context);
  if (!context) throw new Error('PreferencesProvider is required');
  return { ...context, t: (text: Text) => translate(context.preferences.locale, text) };
}

const button = cva('button', { variants: { variant: { solid: 'button-solid', subtle: 'button-subtle' } }, defaultVariants: { variant: 'subtle' } });

export function Controls() {
  const { preferences, change, t } = usePreferences();
  const dark = preferences.theme === 'dark';
  return <div className="controls">
    <button type="button" className={button()} aria-label={t(['تبديل اللغة', 'Switch language'])}
      onClick={() => change({ ...preferences, locale: preferences.locale === 'ar' ? 'en' : 'ar' })}>
      <Globe2 size={16} aria-hidden="true" /> <span>{t(['English', 'العربية'])}</span>
    </button>
    <button type="button" className={button()} aria-pressed={dark} aria-label={t(['الوضع الداكن', 'Dark mode'])}
      onClick={() => change({ ...preferences, theme: dark ? 'light' : 'dark' })}>
      {dark ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
    </button>
  </div>;
}

export function Brand({ href = '/' }: { href?: string }) {
  return <a className="brand" href={href}><span className="brand-icon"><Layers3 size={20} aria-hidden="true" /></span><b dir="ltr">ERP Platform</b></a>;
}

const operations = [
  { icon: ClipboardList, name: ['المبيعات', 'Sales'], description: ['عروض الأسعار وأوامر البيع والتسليم', 'Quotations, sales orders and deliveries'] },
  { icon: Database, name: ['المحاسبة', 'Accounting'], description: ['دفتر الأستاذ والفترات المالية', 'General ledger and fiscal periods'] },
] as const;

const management = [
  { icon: Building2, name: ['الشركات المشتركة', 'Subscriber organizations'], description: ['دليل الاشتراكات والشركات', 'Subscription and company directory'] },
  { icon: Settings2, name: ['إعدادات المنصة', 'Platform configuration'], description: ['خطط الوصول والخصائص', 'Access plans and features'] },
  { icon: ShieldCheck, name: ['سجل المنصة', 'Platform audit'], description: ['مراجعة الإجراءات الإدارية', 'Administrative activity review'] },
] as const;

export function Console({ surface, children }: { surface: 'web' | 'admin'; children?: ReactNode }) {
  const { t, preferences } = usePreferences();
  const [expanded, setExpanded] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [filter, setFilter] = useState('');
  const [workspaceLinks, setWorkspaceLinks] = useState<{ href: string; label: string }[]>([]);
  const command = useRef<HTMLDialogElement>(null);
  const commandQuery = useRef<HTMLInputElement>(null);
  const admin = surface === 'admin';
  const name = admin ? t(['إدارة المنصة', 'Platform administration']) : t(['مساحة الشركة', 'Company workspace']);
  const sections = admin ? (children ? [] : management) : operations.filter(({ name }) => name[1] !== 'Accounting');
  const overview = t(['نظرة عامة', 'Overview']);
  const account = t(['أمان الحساب', 'Account security']);
  const organizationLinks = admin ? [
    { href: '#tenants', label: t(['المؤسسات', 'Organizations']) },
    { href: '#plans', label: t(['الخطط', 'Plans']) },
    { href: '#features', label: t(['الخصائص', 'Features']) },
    { href: '#support', label: t(['الدعم', 'Support']) },
    { href: '#system', label: t(['حالة النظام والسجل', 'System and audit']) },
  ] : [
    { href: '#companies', label: t(['الشركات', 'Companies']) },
    { href: '#branches', label: t(['الفروع', 'Branches']) },
    { href: '#settings', label: t(['إعدادات الشركة', 'Company settings']) },
    { href: '#onboarding', label: t(['إنشاء مؤسسة', 'Create organization']) },
  ];
  const billing = t(admin ? ['فوترة المنصة','Platform billing'] : ['الاشتراك والفوترة','Subscription and billing']);
  const links = [{ href: '#main', label: overview }, ...(children ? organizationLinks : []), { href: '/billing',label: billing },{ href: '/account', label: account }];
  const navigationLinks = new Map([...links, ...workspaceLinks].map((link) => [link.href, link]));
  const results = Array.from(navigationLinks.values()).filter(({ label }) => label.toLocaleLowerCase(preferences.locale).includes(filter.toLocaleLowerCase(preferences.locale).trim()));

  const openCommand = useCallback(() => {
    if (command.current?.open) return;
    setWorkspaceLinks(Array.from(document.querySelectorAll<HTMLAnchorElement>('.enterprise-tabs a[href]'))
      .map((link) => ({ href: link.getAttribute('href') ?? '', label: link.textContent?.trim() ?? '' }))
      .filter((link) => link.href.startsWith('#') && link.label.length > 0));
    setFilter('');
    command.current?.showModal();
    commandQuery.current?.focus();
  }, []);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        openCommand();
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [openCommand]);

  return <div className="console" data-collapsed={collapsed} onKeyDown={(event) => {
    if (event.key === 'Escape' && expanded && !command.current?.open) {
      setExpanded(false);
      document.getElementById('navigation-toggle')?.focus();
    }
  }}>
    <a className="skip-link" href="#main">{t(['تخطَّ إلى المحتوى', 'Skip to content'])}</a>
    <aside id="console-menu" className="sidebar" data-open={expanded}>
      <Brand />
      <nav aria-label={t(['التنقل الرئيسي', 'Main navigation'])}>
        <p className="nav-label">{name}</p>
        <a className="nav-active" href="#main" onClick={() => setExpanded(false)}><LayoutGrid size={17} aria-hidden="true" />{overview}</a>
        {children && <details className="menu-group" open>
          <summary><Building2 size={17} aria-hidden="true" />{admin ? t(['العمليات', 'Operations']) : t(['المؤسسة', 'Organization'])}</summary>
          {organizationLinks.map((link) => <a href={link.href} key={link.href} onClick={() => setExpanded(false)}>{link.label}</a>)}
        </details>}
        <a className="nav-link" href="/billing">{billing}</a>
        {admin && <a className="nav-link" href="/backups">{t(['النسخ الاحتياطي والاستعادة','Backup and recovery'])}</a>}
        <a className="nav-link" href="/account"><ShieldCheck size={17} aria-hidden="true" />{account}</a>
        {sections.length > 0 && <p className="nav-label menu-next">{t(['الوحدات المخطط لها', 'Planned modules'])}</p>}
        {sections.map(({ icon: Icon, name }) => <span key={name[1]} className="nav-disabled" aria-disabled="true"><Icon size={17} aria-hidden="true" />{t(name)}</span>)}
      </nav>
      <div className="sidebar-foot"><CircleHelp size={15} aria-hidden="true" />{t(['بيئة تطوير محلية', 'Local development'])}</div>
    </aside>
    <div className="console-body">
      <header className="console-top">
        <div className="top-start">
          <button id="navigation-toggle" className={button() + ' menu-toggle'} type="button" aria-controls="console-menu" aria-expanded={expanded} aria-label={t(['القائمة', 'Navigation'])} onClick={() => setExpanded(!expanded)}>
            {expanded ? <X size={19} aria-hidden="true" /> : <Menu size={19} aria-hidden="true" />}
          </button>
          <button className={button() + ' desktop-toggle'} type="button" aria-controls="console-menu" aria-expanded={!collapsed} aria-label={t(['طي التنقل الجانبي', 'Toggle sidebar'])} onClick={() => setCollapsed(!collapsed)}><Menu size={17} aria-hidden="true" /></button>
          <nav className="console-breadcrumbs" aria-label={t(['مسار التنقل', 'Breadcrumb'])}><span>{name}</span><span aria-hidden="true">/</span><span>{overview}</span></nav>
        </div>
        <div className="console-actions">
          <button className={button() + ' command-toggle'} type="button" aria-label={t(['بحث في التنقل', 'Search navigation'])} onClick={openCommand}><Search size={17} aria-hidden="true" /><span>{t(['بحث', 'Search'])}</span><kbd>Ctrl K</kbd></button>
          <Controls />
          <details className="profile-menu">
            <summary aria-label={t(['قائمة الحساب', 'Account menu'])}><UserRound size={18} aria-hidden="true" /></summary>
            <a href="/account">{account}</a>
          </details>
        </div>
      </header>
      <dialog ref={command} className="command-dialog" aria-labelledby="command-heading" onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          command.current?.close();
        }
      }}>
        <div className="command-header"><h2 id="command-heading">{t(['بحث في التنقل', 'Search navigation'])}</h2>
          <button className={button()} type="button" aria-label={t(['إغلاق', 'Close'])} onClick={() => command.current?.close()}><X size={16} aria-hidden="true" /></button>
        </div>
        <label className="sr-only" htmlFor="command-query">{t(['بحث', 'Search'])}</label>
        <input ref={commandQuery} id="command-query" type="search" value={filter} onChange={(event) => setFilter(event.target.value)} />
        <nav aria-label={t(['نتائج البحث', 'Search results'])}>
          {results.length ? results.map((link) => <a key={link.href} href={link.href} onClick={() => command.current?.close()}>{link.label}</a>) : <p>{t(['لا توجد نتائج.', 'No matches.'])}</p>}
        </nav>
      </dialog>
      <main id="main" className="workspace" tabIndex={-1}>
        <div className="workspace-heading">
          <div><h1>{name}</h1>
          <p>{admin ? t(['إعدادات المنصة وإدارة المشتركين.', 'Platform configuration and subscriber administration.'])
            : t(['إدارة المؤسسات والشركات والفروع المتاحة لحسابك.', 'Manage the organizations, companies, and branches available to your account.'])}</p></div>
          {children && <a className={button({ variant: 'solid' })} href={admin ? '#support' : '#onboarding'}><Plus size={16} aria-hidden="true" />
            {admin ? t(['طلب دعم', 'Support case']) : t(['إنشاء مؤسسة', 'Create organization'])}</a>}
        </div>
        {children ?? <section className="empty-panel" aria-labelledby="empty-heading">
          <div className="panel-icon"><ShieldCheck size={22} aria-hidden="true" /></div>
          <div><h2 id="empty-heading">{t(['بيانات المنصة غير متاحة حاليًا', 'Platform data is unavailable'])}</h2>
          <p>{t(['إدارة المشتركين لم تُفعّل بعد. يمكنك إدارة جلسات حسابك من أمان الحساب.', 'Subscriber administration is pending. Manage your sessions in Account security.'])}</p></div>
        </section>}
      </main>
    </div>
  </div>;
}

const publicPages = {
  features: { title: ['الخصائص', 'Features'], text: ['نعمل على ربط المبيعات والمشتريات والمخزون والمحاسبة في مساحة واحدة. هذه الوظائف ضمن خطة التطوير.', 'Sales, purchasing, inventory and accounting are planned for one connected workspace.'] },
  pricing: { title: ['الأسعار', 'Pricing'], text: ['الأسعار وتفاصيل الاشتراك ستُنشر بعد اعتماد الخطط.', 'Pricing and subscription details will be published when plans are approved.'] },
  contact: { title: ['تواصل معنا', 'Contact'], text: ['قنوات التواصل ستتاح عند الإطلاق.', 'Contact channels will be available at launch.'] },
  privacy: { title: ['الخصوصية', 'Privacy'], text: ['سياسة الخصوصية قيد الإعداد وستُنشر بعد مراجعتها.', 'The privacy policy is being prepared and will be published after review.'] },
  terms: { title: ['الشروط', 'Terms'], text: ['شروط الاستخدام قيد الإعداد وستُنشر بعد مراجعتها.', 'The terms of use are being prepared and will be published after review.'] },
} satisfies Record<string, { title: Text; text: Text }>;

type PublicPage = keyof typeof publicPages;

export function MarketingFrame({ children }: { children: ReactNode }) {
  const { t } = usePreferences();
  const [open, setOpen] = useState(false);
  return <div className="marketing">
    <a className="skip-link" href="#main">{t(['تخطَّ إلى المحتوى', 'Skip to content'])}</a>
    <header className="marketing-top public-width">
      <Brand />
      <button type="button" className={button() + ' public-menu'} aria-controls="public-nav" aria-expanded={open} aria-label={t(['القائمة', 'Navigation'])} onClick={() => setOpen(!open)}><Menu size={20} aria-hidden="true" /></button>
      <nav className="marketing-nav" id="public-nav" data-open={open} aria-label={t(['التنقل الرئيسي', 'Main navigation'])}>
        {(['features', 'pricing', 'contact'] as const).map((page) => <a key={page} href={'/' + page}>{t(publicPages[page].title)}</a>)}
      </nav>
      <Controls />
    </header>
    {children}
    <footer className="marketing-foot public-width"><Brand /><nav aria-label={t(['روابط قانونية', 'Legal links'])}>
      <a href="/privacy">{t(publicPages.privacy.title)}</a><a href="/terms">{t(publicPages.terms.title)}</a>
    </nav></footer>
  </div>;
}

export function MarketingPage({ page,children }: { page: 'home' | PublicPage; children?: ReactNode }) {
  const { t, preferences } = usePreferences();
  const Arrow = preferences.locale === 'ar' ? ArrowDownLeft : ArrowUpRight;
  if (page === 'home') return <main id="main" className="public-width" tabIndex={-1}>
    <section className="hero">
      <div className="hero-text">
        <h1>{t(['نظام ERP للتجارة والتوزيع', 'ERP for trade and distribution'])}</h1>
        <p>{t(['من طلب الشراء إلى التسليم والحسابات. نطوّر مساحة واحدة تربط العمليات اليومية لشركات التجارة والتوزيع.', 'From purchase order to delivery and accounting. We’re building one workspace for the daily operations of trading and distribution businesses.'])}</p>
        <a className={button({ variant: 'solid' })} href="/features">{t(['استكشف الخصائص المخطط لها', 'Explore planned features'])}<Arrow size={17} aria-hidden="true" /></a>
      </div>
      <div className="hero-visual" aria-hidden="true">
        {operations.map(({ icon: Icon, name }, index) => <div className={'visual-row visual-' + index} key={name[1]}><Icon size={23} />{t(name)}</div>)}
      </div>
    </section>
  </main>;
  const entry = publicPages[page];
  return <main id="main" className="public-width public-page" tabIndex={-1}>
    <h1>{t(entry.title)}</h1>{children ?? <p>{t(entry.text)}</p>}
    {page === 'features' && <section className="module-grid" aria-label={t(['الخصائص المخطط لها', 'Planned features'])}>
      {operations.map(({ icon: Icon, name, description }) => <article className="module" key={name[1]}><Icon size={23} aria-hidden="true" /><h2>{t(name)}</h2><p>{t(description)}</p></article>)}
    </section>}
  </main>;
}

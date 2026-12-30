import { motion } from "motion/react";
import type { ReactNode } from "react";
import {
  LUREX_PALLET,
  LUREX_VIDEO,
  lurexBenefits,
  lurexComparison,
  lurexFaqs,
  lurexRegions,
  lurexSpecs,
  lurexSteps,
} from "./lurex";
import "./lurex.css";

type Nav = (path: string) => void;

function Link({ to, navigate, className, children }: { to: string; navigate: Nav; className?: string; children: ReactNode }) {
  return (
    <a
      className={className}
      href={to}
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}

const iconPaths: Record<string, ReactNode> = {
  mesh: (<><path d="M4 4l16 16M20 4L4 20M12 2v20M2 12h20" /><circle cx="12" cy="12" r="2.4" /><circle cx="4" cy="4" r="1.3" /><circle cx="20" cy="4" r="1.3" /><circle cx="4" cy="20" r="1.3" /><circle cx="20" cy="20" r="1.3" /></>),
  pipe: (<><rect x="3" y="8" width="18" height="8" rx="2" /><path d="M7 8v8M17 8v8" /><path d="M9.5 12.5l1.8 1.8 3.4-3.6" /></>),
  wellbore: (<><path d="M9 3v13l3 5 3-5V3" /><path d="M5 6c-1.5 2-1.5 5 0 7M19 6c1.5 2 1.5 5 0 7" /></>),
  polymer: (<><circle cx="6" cy="12" r="3" /><circle cx="18" cy="12" r="3" /><path d="M9 12h6" /><path d="M6 5v1M18 18v1" /></>),
  rheology: (<><path d="M3 17c3 0 3-10 6-10s3 10 6 10 3-6 6-6" /><path d="M3 21h18" /></>),
  leaf: (<><path d="M5 19c0-8 5-14 14-14 0 9-5 14-14 14z" /><path d="M5 19l8-8" /></>),
};

function Icon({ name }: { name: string }) {
  return (
    <svg className="lurex-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {iconPaths[name]}
    </svg>
  );
}

function SpeakButton({ navigate, className = "" }: { navigate: Nav; className?: string }) {
  return (
    <Link to="/contact-us" navigate={navigate} className={`button-primary ${className}`}>
      Speak to a representative
      <b aria-hidden="true">↗</b>
    </Link>
  );
}

export default function LurexPage({ navigate, breadcrumbs }: { navigate: Nav; breadcrumbs: ReactNode }) {
  return (
    <main id="main" className="standalone-page lurex-page">
      {breadcrumbs}
      <section className="lurex-hero">
        <motion.div className="lurex-hero-copy" initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.7 }}>
          <Link className="product-back" to="/drilling-fluid-systems" navigate={navigate}>← Fluid Systems</Link>
          <span className="page-label">Anti-accretion additive · Bitumen control</span>
          <h1>Lurex <span>anti-accretion additive for bitumen control in heavy oil and oil sands drilling</span></h1>
          <p>
            Lurex is an anti-accretion additive: a hydrophobically modified polymer for bitumen control in horizontal heavy oil and oil sands wells. It bonds to itself, forming a mesh that traps bitumen on contact, keeping drill pipe, BHA and surface equipment clean.
          </p>
          <div className="lurex-hero-actions">
            <SpeakButton navigate={navigate} />
            <a className="lurex-ghost" href="#lurex-video">Watch how Lurex works <b aria-hidden="true">↓</b></a>
          </div>
          <ul className="lurex-chips" aria-label="Lurex highlights">
            <li>Typical dosage 1–2 kg/m³</li>
            <li>No low pH required</li>
            <li>22.68 kg bags</li>
          </ul>
        </motion.div>
        <motion.div className="lurex-hero-visual" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.7 }}>
          <div className="product-orbit" aria-hidden="true" />
          <img src={LUREX_PALLET.src} alt={LUREX_PALLET.alt} width={800} height={800} fetchPriority="high" decoding="async" />
        </motion.div>
      </section>

      <section className="lurex-video-section section-wide" id="lurex-video" aria-labelledby="lurex-video-title">
        <div className="lurex-section-heading">
          <span className="eyebrow">See Lurex in action</span>
          <h2 id="lurex-video-title">Bitumen control, <em>from the wellbore to surface.</em></h2>
          <p>Watch how Lurex traps black bitumen so drill pipe, BHA and surface equipment stay clean in heavy oil and oil sands drilling.</p>
        </div>
        <figure className="lurex-video-frame">
          <video
            controls
            playsInline
            preload="metadata"
            poster={LUREX_VIDEO.poster}
            width={LUREX_VIDEO.width}
            height={LUREX_VIDEO.height}
            aria-label={LUREX_VIDEO.name}
          >
            <source src={LUREX_VIDEO.src} type="video/mp4" />
            <track kind="captions" src={LUREX_VIDEO.captions} srcLang="en" label="English" />
            Your browser does not support embedded video. <a href={LUREX_VIDEO.src}>Download the Lurex video</a>.
          </video>
        </figure>
      </section>

      <section className="lurex-benefits section-wide" aria-labelledby="lurex-benefits-title">
        <div className="lurex-section-heading">
          <span className="eyebrow">Why Lurex</span>
          <h2 id="lurex-benefits-title">Built to keep heavy oil wells <em>clean and stable.</em></h2>
        </div>
        <div className="lurex-benefit-grid">
          {lurexBenefits.map((benefit) => (
            <article className="lurex-benefit-card" key={benefit.title}>
              <span className="lurex-icon-wrap"><Icon name={benefit.icon} /></span>
              <h3>{benefit.title}</h3>
              <p>{benefit.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="lurex-how section-wide" aria-labelledby="lurex-how-title">
        <div className="lurex-section-heading">
          <span className="eyebrow">How it works</span>
          <h2 id="lurex-how-title">A mesh that traps bitumen <em>on contact.</em></h2>
          <p>Lurex is a hydrophobically modified polymer. Instead of dissolving bitumen, it bonds to itself and forms a mesh that traps bitumen, which helps minimize washout and protect wellbore stability.</p>
        </div>
        <ol className="lurex-steps">
          {lurexSteps.map((step, index) => (
            <li key={step.title}>
              <span className="lurex-step-number">{String(index + 1).padStart(2, "0")}</span>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="lurex-compare section-wide" aria-labelledby="lurex-compare-title">
        <div className="lurex-section-heading">
          <span className="eyebrow">Lurex compared with encapsulants</span>
          <h2 id="lurex-compare-title">Bitumen control that works <em>with your polymers.</em></h2>
        </div>
        <div className="lurex-compare-grid">
          {lurexComparison.map((item) => (
            <article className={item.title === "Lurex" ? "lurex-compare-card is-lurex" : "lurex-compare-card"} key={item.title}>
              <h3>{item.title}</h3>
              <p>{item.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="lurex-specs section-wide" aria-labelledby="lurex-specs-title">
        <div className="lurex-specs-visual">
          <div className="product-orbit" aria-hidden="true" />
          <img src={LUREX_PALLET.src} alt="Pallet of light green bags of Lurex off-white, water-soluble anti-accretion powder" width={800} height={800} loading="lazy" decoding="async" />
        </div>
        <div className="lurex-specs-copy">
          <span className="eyebrow">Product specifications</span>
          <h2 id="lurex-specs-title">Lurex <em>at a glance.</em></h2>
          <p>Lurex is supplied as an off-white, water-soluble powder in 22.68 kg bags on pallets, ready for the mud system on horizontal heavy oil and oil sands wells.</p>
          <table className="lurex-spec-table">
            <caption>Lurex product specifications</caption>
            <tbody>
              {lurexSpecs.map(([label, value]) => (
                <tr key={label}><th scope="row">{label}</th><td>{value}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="lurex-regions section-wide" aria-labelledby="lurex-regions-title">
        <div>
          <span className="eyebrow">Heavy oil and oil sands drilling</span>
          <h2 id="lurex-regions-title">Bitumen control for Western Canadian <em>heavy oil.</em></h2>
          <p>From our Calgary office, UniqEnergy supports horizontal heavy oil and oil sands drilling across Alberta and Saskatchewan, including the Athabasca, Cold Lake and Lloydminster heavy oil areas.</p>
          <ul className="lurex-region-list">{lurexRegions.map((region) => <li key={region}>{region}</li>)}</ul>
        </div>
        <div className="lurex-regions-links">
          <Link to="/drilling-fluid-systems" navigate={navigate}>Explore all drilling fluid systems <b aria-hidden="true">↗</b></Link>
          <Link to="/locations" navigate={navigate}>Find a service location <b aria-hidden="true">↗</b></Link>
        </div>
      </section>

      <section className="seo-faqs section-wide lurex-faqs" aria-labelledby="frequently-asked-questions">
        <span className="eyebrow">Technical questions</span>
        <h2 id="frequently-asked-questions">Frequently asked questions</h2>
        <div>{lurexFaqs.map((item) => <details key={item.question}><summary>{item.question}</summary><p>{item.answer}</p></details>)}</div>
      </section>

      <section className="lurex-cta section-wide" aria-labelledby="lurex-cta-title">
        <div>
          <span className="eyebrow">Talk to UniqEnergy</span>
          <h2 id="lurex-cta-title">Planning a horizontal heavy oil <em>or oil sands well?</em></h2>
          <p>Built on a natural polymer, Lurex breaks down cleanly, with no risk of formation damage. Speak to a representative about Lurex for your mud system.</p>
          <SpeakButton navigate={navigate} />
        </div>
      </section>
    </main>
  );
}

export function LurexHomeFeature({ navigate }: { navigate: Nav }) {
  return (
    <section className="lurex-home-feature section-wide" aria-labelledby="lurex-home-title">
      <div className="lurex-home-card">
        <div className="lurex-home-media">
          <Link to="/drilling-fluid-systems/lurex" navigate={navigate} className="lurex-home-poster">
            <picture>
              <source srcSet={LUREX_VIDEO.posterWebp} type="image/webp" />
              <img src={LUREX_VIDEO.poster} alt={LUREX_VIDEO.posterAlt} width={1280} height={720} loading="lazy" decoding="async" />
            </picture>
            <span className="lurex-home-play" aria-hidden="true">▶</span>
          </Link>
          <img className="lurex-home-pallet" src={LUREX_PALLET.src} alt={LUREX_PALLET.alt} width={800} height={800} loading="lazy" decoding="async" />
        </div>
        <div className="lurex-home-copy">
          <span className="eyebrow">Featured product · Lurex</span>
          <h2 id="lurex-home-title">Bitumen control for <em>heavy oil and oil sands wells.</em></h2>
          <p>Lurex is an anti-accretion additive: a hydrophobically modified polymer that bonds to itself, forming a mesh that traps bitumen on contact, keeping drill pipe, BHA and surface equipment clean.</p>
          <Link to="/drilling-fluid-systems/lurex" navigate={navigate} className="text-link">Explore Lurex <b>↗</b></Link>
        </div>
      </div>
    </section>
  );
}

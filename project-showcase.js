import { projects } from './projects.js';

const featured = projects.filter((project) => project.featured);
const archive = projects.filter((project) => !project.featured);
const arrow = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function makeImage(project, className, eager = false) {
  const frame = document.createElement('div');
  frame.className = className;
  frame.dataset.fallback = project.name;
  frame.setAttribute('aria-label', project.name + ' preview');

  const skeleton = document.createElement('span');
  skeleton.className = 'project-image-skeleton';
  skeleton.setAttribute('aria-hidden', 'true');
  frame.append(skeleton);

  const image = document.createElement('img');
  image.className = className.includes('archive-thumb') ? '' : 'project-featured-image';
  image.src = project.image || `projects/${project.id}.svg`;
  image.alt = project.name + ' project preview';
  image.loading = eager ? 'eager' : 'lazy';
  image.decoding = 'async';
  if (eager) image.fetchPriority = 'high';

  const loaded = () => frame.classList.add('is-loaded');
  image.addEventListener('load', loaded, { once: true });
  image.addEventListener('error', () => {
    frame.classList.add('is-failed');
    image.remove();
  }, { once: true });
  if (image.complete && image.naturalWidth > 0) loaded();
  frame.append(image);
  return frame;
}

function makeProjectModalData(project) {
  return {
    title: project.name,
    subtitle: project.category + ' · ' + project.status,
    description: project.description,
    src: project.image || `projects/${project.id}.svg`,
    alt: project.name + ' project preview',
    deliverables: project.features,
    tools: project.technologies,
    link: project.liveUrl,
    github: project.githubUrl
  };
}

function makeFeaturedCard(project, index) {
  const article = document.createElement('article');
  article.className = 'project-featured-card' + (index % 2 ? ' is-reversed' : '');
  article.dataset.projectReveal = '';

  const visual = makeImage(project, 'project-featured-visual', index === 0);
  const indexTag = document.createElement('span');
  indexTag.className = 'project-featured-index';
  indexTag.textContent = String(index + 1).padStart(2, '0') + ' / ' + String(featured.length).padStart(2, '0');
  visual.append(indexTag);

  const copy = document.createElement('div');
  copy.className = 'project-featured-copy';

  const meta = document.createElement('div');
  meta.className = 'project-project-meta';
  const dot = document.createElement('span');
  dot.className = 'project-status-dot';
  dot.setAttribute('aria-hidden', 'true');
  const category = document.createElement('span');
  category.textContent = project.category;
  const status = document.createElement('span');
  status.textContent = project.status;
  meta.append(dot, category, document.createTextNode(' / '), status);

  const title = document.createElement('h3');
  title.className = 'project-featured-title';
  title.textContent = project.name;

  const tagline = document.createElement('p');
  tagline.className = 'project-featured-tagline';
  tagline.textContent = project.tagline;

  const description = document.createElement('p');
  description.className = 'project-featured-description';
  description.textContent = project.description;

  const tools = document.createElement('div');
  tools.className = 'project-tech-list';
  project.technologies.forEach((technology) => {
    const chip = document.createElement('span');
    chip.className = 'project-tech-chip';
    chip.textContent = technology;
    tools.append(chip);
  });

  const actions = document.createElement('div');
  actions.className = 'project-card-actions';
  const details = document.createElement('button');
  details.type = 'button';
  details.className = 'project-action-button';
  details.innerHTML = 'Explore project ' + arrow;
  details.addEventListener('click', () => window.openProjectModal?.(makeProjectModalData(project)));
  actions.append(details);

  if (project.liveUrl) {
    const live = document.createElement('a');
    live.className = 'project-action-link';
    live.href = project.liveUrl;
    live.target = '_blank';
    live.rel = 'noopener noreferrer';
    live.innerHTML = 'Live preview ' + arrow;
    actions.append(live);
  }

  copy.append(meta, title, tagline, description, tools, actions);
  article.append(visual, copy);
  return article;
}

function makeArchiveRow(project, index) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'project-archive-row';
  button.dataset.projectReveal = '';
  button.setAttribute('aria-label', 'View details for ' + project.name);

  const number = document.createElement('span');
  number.className = 'project-archive-number';
  number.textContent = String(index + 1).padStart(2, '0');

  const thumbnail = makeImage(project, 'project-archive-thumb');
  const info = document.createElement('span');
  info.className = 'project-archive-info';

  const name = document.createElement('span');
  name.className = 'project-archive-name';
  name.textContent = project.name;

  const tagline = document.createElement('span');
  tagline.className = 'project-archive-tagline';
  tagline.textContent = project.tagline;

  info.append(name, tagline);

  const category = document.createElement('span');
  category.className = 'project-archive-category';
  category.textContent = project.category + ' · ' + project.status;

  const arrowWrap = document.createElement('span');
  arrowWrap.className = 'project-archive-arrow';
  arrowWrap.innerHTML = arrow;
  button.append(number, thumbnail, info, category, arrowWrap);
  button.addEventListener('click', () => window.openProjectModal?.(makeProjectModalData(project)));
  return button;
}

function initRevealMotion() {
  const targets = document.querySelectorAll('[data-project-reveal]');
  if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    targets.forEach((target) => target.classList.add('is-visible'));
    return;
  }
  document.documentElement.classList.add('project-motion-ready');
  const observer = new IntersectionObserver((entries, instance) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-visible');
      instance.unobserve(entry.target);
    });
  }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
  targets.forEach((target) => observer.observe(target));
}

function renderProjectShowcase() {
  const featuredRoot = document.getElementById('featured-project-list');
  const archiveRoot = document.getElementById('more-projects-list');
  if (!featuredRoot || !archiveRoot) return;

  featuredRoot.replaceChildren(...featured.map(makeFeaturedCard));
  archiveRoot.replaceChildren(...archive.map(makeArchiveRow));
  initRevealMotion();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', renderProjectShowcase, { once: true });
} else {
  renderProjectShowcase();
}

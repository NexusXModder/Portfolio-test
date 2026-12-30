const projects = [
  {
    id: 'nexus-license',
    name: 'Nexus License System',
    tagline: 'License-key access control for web applications.',
    description: 'A self-hosted licensing and website authorisation API. It manages license keys and client IDs, with database-backed records and protected administrative operations.',
    features: ['License key validation', 'Client ID management', 'Access-token verification', 'Admin-protected operations'],
    category: 'API',
    status: 'Live',
    technologies: ['Node.js', 'Express', 'Supabase', 'JWT', 'Zod', 'Helmet'],
    image: 'projects/nexus-license.jpg',
    liveUrl: 'https://nexus-license.onrender.com',
    githubUrl: 'https://github.com/NexusXModder/License',
    featured: true,
    wheel: false
  },
  {
    id: 'ludo-verse',
    name: 'LudoVerse',
    tagline: 'A browser-based Ludo game with online rooms.',
    description: 'A browser-based Ludo project with a computer opponent and private online rooms. The game uses a deterministic rules engine, server-authoritative moves and Cloudflare Durable Objects for multiplayer sessions.',
    features: ['VS Computer mode', 'Private online rooms', 'Server-authoritative gameplay', 'Realtime multiplayer'],
    category: 'Game',
    status: 'Live',
    technologies: ['TypeScript', 'Canvas 2D', 'Cloudflare Workers', 'Durable Objects', 'WebSockets'],
    image: 'projects/ludo-verse.jpg',
    liveUrl: 'https://ludoverse.nexusxmodder.workers.dev/',
    githubUrl: '',
    featured: true,
    wheel: false
  },
  {
    id: 'nexus-chat',
    name: 'Nexus Chat',
    tagline: 'Realtime one-to-one messaging with username discovery.',
    description: 'A Telegram-inspired web messenger for private one-to-one conversations. Users sign in anonymously, choose a username, find people by exact username and exchange messages in real time.',
    features: ['Anonymous sign-in', 'Username-based discovery', 'Realtime private chats', 'Profile avatars'],
    category: 'Web App',
    status: 'Live',
    technologies: ['Next.js', 'TypeScript', 'Supabase', 'PostgreSQL', 'Vercel'],
    image: 'projects/nexus-chat.jpg',
    liveUrl: 'https://nexus-chat-neon-three.vercel.app/',
    githubUrl: '',
    featured: true,
    wheel: false
  },
  {
    id: 'telegram-github-bot',
    name: 'Telegram GitHub Repository Bot',
    tagline: 'Manage GitHub repositories through Telegram.',
    description: 'A Telegram bot that connects to the GitHub API so authorised users can work with their repositories from chat, including ZIP uploads, file browsing and editing, and repository settings.',
    features: ['Repository listing and selection', 'ZIP upload', 'File browsing and editing', 'Repository creation and deletion', 'Public/private visibility controls'],
    category: 'Bot',
    status: 'Live',
    technologies: ['Python', 'Telegram Bot API', 'GitHub REST API', 'Flask'],
    image: 'projects/telegram-github-bot.jpg',
    liveUrl: 'https://nexustgbot.de.deplexo.com/',
    githubUrl: 'https://github.com/NexusXModder/telegram-repo-bot',
    featured: true,
    wheel: false
  },
  {
    id: 'aether-vault',
    name: 'Aether Vault',
    tagline: 'A file vault with encryption in the browser.',
    description: 'A browser-based private file vault. New uploads can be encrypted in the browser with the Web Crypto API before they are sent to storage.',
    features: ['Client-side file encryption', 'Separate vault passphrase', 'Encrypted file handling', 'Private file storage'],
    category: 'Security',
    status: 'Live',
    technologies: ['JavaScript', 'Web Crypto API', 'Supabase Storage'],
    image: 'projects/aether-vault.jpg',
    liveUrl: 'https://my-vault21.netlify.app/',
    githubUrl: '',
    featured: false,
    wheel: true
  },
  {
    id: 'our-journey',
    name: 'Our Journey Tracker',
    tagline: 'A live counter and interactive web experience.',
    description: 'A personal web experience centred on a live counter, with a small collection of additional interactive pages.',
    features: ['Live counter', 'Interactive pages', 'Custom front-end'],
    category: 'Web App',
    status: 'Live',
    technologies: ['HTML', 'CSS', 'JavaScript', 'Node.js', 'Express', 'Render'],
    image: 'projects/our-journey.jpg',
    liveUrl: 'https://our-journey-counter.netlify.app/',
    githubUrl: 'https://github.com/NexusXModder/journey-counter-AN',
    featured: false,
    wheel: true
  },
  {
    id: 'nexus-weather',
    name: 'Nexus Weather',
    tagline: 'A global weather explorer powered by live data.',
    description: 'A weather explorer built with Open-Meteo data, with country search, current conditions and a seven-day forecast. The interface uses live API responses rather than placeholder weather data.',
    features: ['Country search', 'Live weather conditions', 'Seven-day forecast', 'Global coverage'],
    category: 'Web App',
    status: 'Live',
    technologies: ['JavaScript', 'Open-Meteo API', 'Render'],
    image: 'projects/nexus-weather.jpg',
    liveUrl: 'https://journey-counter-an.onrender.com/Weather.html',
    githubUrl: 'https://github.com/NexusXModder/journey-counter-AN',
    featured: false,
    wheel: true
  },
  {
    id: 'nasa-live-broadcast',
    name: 'NASA Archive Explorer',
    tagline: 'Search NASA photographs, video and audio.',
    description: 'A browser-based explorer for NASA’s public Images and Video Library. Search the archive, preview media and open or download available assets.',
    features: ['NASA media search', 'Photo and video discovery', 'Media previews', 'Asset downloads where available'],
    category: 'Web App',
    status: 'Live',
    technologies: ['JavaScript', 'NASA Images and Video Library API', 'Render'],
    image: 'projects/nasa-live-broadcast.jpg',
    liveUrl: 'https://journey-counter-an.onrender.com/Nasa.html',
    githubUrl: 'https://github.com/NexusXModder/journey-counter-AN',
    featured: false,
    wheel: true
  }
];

const imageFor = (project) => project.image || `projects/${project.id}.svg`;

const featuredItems = projects
  .filter((project) => project.featured)
  .map((project) => ({
    src: imageFor(project),
    alt: project.name,
    title: project.name,
    subtitle: project.tagline,
    description: project.description,
    deliverables: project.features,
    tools: project.technologies,
    link: project.liveUrl,
    github: project.githubUrl
  }));

const workItems = projects
  .filter((project) => project.wheel)
  .map((project) => ({
    title: project.name,
    subtitle: project.tagline,
    description: project.description,
    image: imageFor(project),
    src: imageFor(project),
    href: project.liveUrl,
    stats: `${project.category} • ${project.status}`,
    tools: project.technologies,
    deliverables: project.features,
    link: project.liveUrl,
    github: project.githubUrl
  }));

export { featuredItems, projects, workItems };

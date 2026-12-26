window.HARVESTHOME_CONFIG = {
  APP_NAME: "HarvestHome",
  PUBLIC_APP_URL: "https://harvesthome.ng",
  VERSION: "V8",
  SECURITY: { TURNSTILE_ENABLED: false, MAX_LOGIN_ATTEMPTS_PER_SESSION: 5 },
  MONETIZATION: {
    ADSENSE_ENABLED: false,
    ADSENSE_CLIENT_ID: "",
    DIRECT_ADVERTISING_ENABLED: true,
    FEATURED_LISTINGS_ENABLED: true
  },
  // ImageKit uploads remain disabled until Worker secrets are configured and production smoke-tested.
  IMAGEKIT_UPLOADS_ENABLED: true,
  IMAGEKIT_URL_ENDPOINT: "https://ik.imagekit.io/eddbqpqb8",
  SUPABASE_URL: "https://dbariugnwgzbhxvtbcpz.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRiYXJpdWdud2d6Ymh4dnRiY3B6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTAxOTAxNjUsImV4cCI6MjEwNTc2NjE2NX0.LtnUyH6WHZ1hLNhrAN42DvzW9-Y1TyXYlj6b5gj2v6s",
  PAYSTACK_PUBLIC_KEY: "pk_live_872ee42e90a0cb7cc62432a02abb77a1f4b4dae1",
  MAP_PROVIDER: "OpenStreetMap",
  MAX_IMAGE_FILES: 6,
  MAX_VIDEO_FILES: 1,
  MAX_VIDEO_MB: 25,
  DEFAULT_COUNTRY: "Nigeria",
  DEFAULT_CURRENCY: "NGN",
  SUPPORTED_COUNTRIES: [
    { name:"Nigeria", code:"NG", currency:"NGN", symbol:"₦" }, { name:"Ghana", code:"GH", currency:"GHS", symbol:"GH₵" },
    { name:"Kenya", code:"KE", currency:"KES", symbol:"KSh" }, { name:"South Africa", code:"ZA", currency:"ZAR", symbol:"R" },
    { name:"United Kingdom", code:"GB", currency:"GBP", symbol:"£" }, { name:"United States", code:"US", currency:"USD", symbol:"$" },
    { name:"Canada", code:"CA", currency:"CAD", symbol:"C$" }, { name:"United Arab Emirates", code:"AE", currency:"AED", symbol:"AED " }
  ],
  CATEGORIES: ["All categories", "Products", "Houses", "Land", "Equipment", "Farm Produce", "Commercial Property", "Vehicles & Machinery", "Agricultural Services", "Professional Skill Work"],
  MODES: ["All", "Sale", "Lease"],
  LOCATIONS: { Nigeria:["All locations","Abuja","Lagos","Rivers","Kaduna","Nasarawa","Niger"], Ghana:["All locations","Accra","Kumasi","Takoradi"], Kenya:["All locations","Nairobi","Mombasa","Nakuru"], "South Africa":["All locations","Johannesburg","Cape Town","Durban"], "United Kingdom":["All locations","London","Birmingham","Manchester"], "United States":["All locations","Texas","California","Florida"], Canada:["All locations","Ontario","Alberta","British Columbia"], "United Arab Emirates":["All locations","Dubai","Abu Dhabi","Sharjah"] }
};

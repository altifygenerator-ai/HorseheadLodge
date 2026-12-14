import type {NextConfig} from 'next';
const nextConfig:NextConfig={
  poweredByHeader: false,
  async headers(){return [
    {source:'/:path*',headers:[
      {key:'X-Content-Type-Options',value:'nosniff'},
      {key:'Referrer-Policy',value:'strict-origin-when-cross-origin'},
      {key:'X-Frame-Options',value:'SAMEORIGIN'},
    ]},
    {source:'/operations/:path*',headers:[
      {key:'Cache-Control',value:'private, no-store, max-age=0'},
      {key:'X-Robots-Tag',value:'noindex, nofollow, noarchive'},
      {key:'Referrer-Policy',value:'no-referrer'},
      {key:'X-Frame-Options',value:'DENY'},
    ]},
    {source:'/api/quickbooks/callback',headers:[
      {key:'Cache-Control',value:'no-store'},
      {key:'Referrer-Policy',value:'no-referrer'},
      {key:'X-Robots-Tag',value:'noindex, nofollow'},
    ]},
    // Synthetic preview must never be cached or indexed. Future private routes
    // need equivalent response controls AND verified server-side authorization.
    {source:'/pms-preview/:path*',headers:[
      {key:'Cache-Control',value:'private, no-store, max-age=0'},
      {key:'X-Robots-Tag',value:'noindex, nofollow, noarchive'},
      {key:'Referrer-Policy',value:'no-referrer'},
      {key:'X-Frame-Options',value:'DENY'},
    ]},
  ];},
  async redirects(){return [
    {source:'/wedding',destination:'/weddings',permanent:true},
    {source:'/booking',destination:'/cabins',permanent:true},
    {source:'/corporate',destination:'/corporate-retreats',permanent:true},
    {source:'/contact-us',destination:'/contact',permanent:true},
    {source:'/restaurant',destination:'/things-to-do/restaurants',permanent:true},
    {source:'/winery',destination:'/things-to-do/wineries',permanent:true},
    {source:'/hiking-trails-waterfalls',destination:'/things-to-do/trails',permanent:true},
    {source:'/services',destination:'/amenities',permanent:true},
    {source:'/excursions',destination:'/things-to-do',permanent:true},
    {source:'/events-calender',destination:'/events',permanent:true},
    {source:'/my-calendar',destination:'/events',permanent:true},
    {source:'/elementor-3121',destination:'/blog',permanent:true},
    {source:'/category/category',destination:'/blog',permanent:true},
    {source:'/tag/tag',destination:'/blog',permanent:true},
    // Do NOT redirect /events, /event/*, /blog/*, /gallery or old guest RSVP paths blindly.
  ];},
};
export default nextConfig;

import type {NextConfig} from 'next';
const nextConfig:NextConfig={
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
  ];},
};
export default nextConfig;

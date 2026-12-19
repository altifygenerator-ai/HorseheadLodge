const clips = [
  'IMG_3796', 'IMG_6036', 'IMG_7391', 'IMG_8871', 'IMG_9704',
  'IMG_1455', 'IMG_4609', 'IMG_5240', 'IMG_5486', 'IMG_5501',
] as const;

const originalMediaBase = 'https://horseheadlakecabins.com/wp-content/uploads/2024/01';
export const originalVenueVideos = clips.map((id, index) => ({
  id, poster: '/photos/video-posters/' + (index + 1) + '.jpg',
  source: (process.env.HORSEHEAD_VIDEO_ORIGIN || originalMediaBase).replace(/\/$/, '') + '/' + id + '.mp4',
}));

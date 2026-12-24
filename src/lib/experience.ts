import data from './experience-photos.json';

export type ExperienceCategory =
  | 'Landscape & lake'
  | 'Ceremony spaces'
  | 'Reception & gatherings'
  | 'Real wedding moments'
  | 'Stay & explore';

export type ExperiencePhoto = {
  id: string;
  src: string;
  source: string;
  category: ExperienceCategory;
  alt: string;
  caption: string;
  width: number;
  height: number;
  bytes: number;
};

const originals:Record<string,string>={'img-6897':'/photos/ceremony.jpeg','img-5564':'/photos/hero/5564.jpeg','img-1435':'/photos/hero/1435.jpeg','img-6557':'/photos/hero/6557.jpeg'};
export const experiencePhotos = (data.photos as ExperiencePhoto[]).map(p=>({...p,src:originals[p.id]??p.src}));
export const featured = data.featured;
/** Exact sequence from the existing public gallery; home hero remains separate. */
export const galleryPhotos = data.galleryOrder.map(id => experiencePhotos.find(photo => photo.id===id)!).filter(Boolean);
export const experienceCategories: ExperienceCategory[] = [
  'Landscape & lake',
  'Ceremony spaces',
  'Reception & gatherings',
  'Real wedding moments',
  'Stay & explore',
];
const photoById = new Map(experiencePhotos.map(photo => [photo.id, photo]));
export const getExperiencePhoto = (id: string): ExperiencePhoto => {
  const photo = photoById.get(id);
  if (!photo) throw new Error(`Missing curated experience photo: ${id}`);
  return photo;
};
export const getExperiencePhotos = (ids: readonly string[]): ExperiencePhoto[] => ids.map(getExperiencePhoto);

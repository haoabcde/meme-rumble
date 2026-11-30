import dorm from '../../assets/arenas/thumbnails/dorm-rooftop-v2.jpg';
import harbor from '../../assets/arenas/thumbnails/harbor-illustrated.jpg';
import station from '../../assets/arenas/thumbnails/station-wide-v2.jpg';
import mist from '../../assets/arenas/thumbnails/mist-street-reference.jpg';
import layered from '../../assets/arenas/thumbnails/layered-street-high.jpg';
import village from '../../assets/arenas/thumbnails/village-selected.jpg';
import broadcast from '../../assets/arenas/thumbnails/broadcast-long-master.jpg';

/** Small static previews keep map selection independent of full-size arena loading. */
export const arenaThumbnails: Readonly<Record<string, string>> = {
  'dorm-roof': dorm,
  harbor,
  'star-station': station,
  'mist-street': mist,
  'layered-street': layered,
  'spring-village': village,
  'broadcast-ring': broadcast
};

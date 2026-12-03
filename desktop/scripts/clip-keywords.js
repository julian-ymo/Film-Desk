// Build step (called by fetch-ai.js): CLIP ViT-B/32 text embeddings for the built-in keyword list, so the app
// only needs the image encoder to suggest keywords and to search photos by what is in them.
// Writes ai/clip-keywords.json: { words: [...], dim, emb: base64 Float32 (unit vectors, words × dim) }.
const fs = require('fs');
const path = require('path');

const WORDS = `portrait,self-portrait,group photo,family,friends,couple,wedding,bride,baby,child,children,teenager,elderly person,crowd,
street,city,skyline,skyscraper,architecture,building,house,church,temple,shrine,castle,bridge,tower,ruins,interior,room,kitchen,cafe,restaurant,bar,shop,market,
office,station,train,subway,tram,bus,car,taxi,bicycle,motorcycle,boat,ship,airplane,airport,road,highway,alley,crosswalk,traffic,neon,signs,night,dusk,sunset,sunrise,
golden hour,blue hour,fog,mist,rain,snow,storm,clouds,sky,stars,moon,sun,rainbow,lightning,
landscape,mountains,hills,valley,forest,trees,jungle,field,meadow,farm,vineyard,desert,dunes,canyon,cliff,cave,volcano,glacier,lake,river,waterfall,stream,pond,
beach,sea,ocean,waves,coast,island,harbor,pier,lighthouse,
nature,flowers,cherry blossoms,roses,sunflowers,tulips,leaves,autumn leaves,moss,grass,cactus,plants,garden,park,
animals,dog,cat,bird,horse,cow,sheep,deer,fox,bear,fish,insect,butterfly,bee,wildlife,zoo,
food,breakfast,coffee,tea,dessert,cake,bread,pizza,sushi,ramen,fruit,vegetables,drinks,cocktail,wine,beer,
sports,running,cycling,swimming,surfing,skiing,snowboarding,skateboarding,football,basketball,tennis,golf,hiking,climbing,camping,
concert,music,guitar,piano,dance,festival,fireworks,party,celebration,christmas,halloween,
art,painting,sculpture,museum,graffiti,mural,books,library,
fashion,dress,suit,hat,glasses,shoes,jewelry,makeup,
technology,computer,phone,camera,film camera,
car interior,window,door,stairs,reflection,shadow,silhouette,backlight,bokeh,long exposure,motion blur,
black and white,minimal,abstract,pattern,texture,symmetry,
macro,close-up,detail,hands,eyes,face,smile,
travel,vacation,tourist,hotel,pool,
japan,tokyo,kyoto,paris,london,new york,
winter,spring,summer,autumn,
indoor,outdoor,daylight,studio,flash,candid,
document,screenshot,text,receipt,whiteboard`.split(',').map(s => s.trim()).filter(Boolean);

module.exports = async function clipKeywords(outDir) {
  let T;
  try { T = await import('@huggingface/transformers'); } catch (e) { console.log('clip keywords: transformers.js not installed:', e.message); return null; }
  const id = 'Xenova/clip-vit-base-patch32';
  const tok = await T.AutoTokenizer.from_pretrained(id);
  const model = await T.CLIPTextModelWithProjection.from_pretrained(id, { dtype: 'fp32' });
  const words = Array.from(new Set(WORDS));
  const dim = 512, out = new Float32Array(words.length * dim);
  for (let i = 0; i < words.length; i += 32) {
    const part = words.slice(i, i + 32).map(w => 'a photo of ' + w);
    const inputs = tok(part, { padding: true, truncation: true });
    const { text_embeds } = await model(inputs);
    const d = text_embeds.data;
    for (let k = 0; k < part.length; k++) {
      let n = 0; for (let j = 0; j < dim; j++) n += d[k * dim + j] ** 2;
      n = Math.sqrt(n) || 1;
      for (let j = 0; j < dim; j++) out[(i + k) * dim + j] = d[k * dim + j] / n;
    }
  }
  fs.writeFileSync(path.join(outDir, 'clip-keywords.json'), JSON.stringify({ model: id, words, dim, emb: Buffer.from(out.buffer).toString('base64') }));
  console.log('clip keywords:', words.length, 'words');
  return { words: words.length };
};
if (require.main === module) module.exports(path.join(__dirname, '..', 'ai'));

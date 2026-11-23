// The built-in voice of the Mac, Windows and Linux app and the phone apps (src/kit/talk.js): Gradium's Phonon 31M en
// (Apache 2.0, built on Kyutai's Pocket TTS), its word pieces and Gradium's 102 voices, packed into one file of 8-bit
// numbers by scripts/talk-pack.mjs from Gradium's own files at the revisions below. The games workflow uploads it to the
// games host once (ml/<TALK_VERSION>/, beside the face tracking files) and the app downloads it the first time a
// character speaks, checks it against TALK_SHA256, and keeps it.
// Bump TALK_VERSION (and the hash: the pack script prints it) whenever the file changes, a voice's hz, kind or lang
// included (they are packed in: npm run talk-test fails when the hash is out of date).

export const TALK_VERSION = 'phonon-31m-en-1';
export const TALK_FILE = 'phonon-31m-en.gsv';
export const TALK_SHA256 = '289754b868f0fa09b5938e61c2aa4f29984287ae0e67f96cab0e7e42415bf576';
export const TALK_SOURCE = {
  repo: 'gradium/phonon-31m-en',
  revision: '8f7a37c94a4c58b04c8287300c53f11d2e208eae',
  voices: { repo: 'gradium/phonon-voices', revision: '0ee17205f254b5abc43b266c8a0f215565c352f7' },
};

// Gradium's voices (gradium/phonon-voices, Apache 2.0, each what Phonon's speaker encoder heard of its speaker): id is
// its file there. kind: Gradium's own label, a woman's or a man's; 'character' for the 12 made with Gradium's Voice
// Design (an ogre, a pirate captain, a snow queen...), cast only when asked for by name. hz: its middle pitch over six
// lines from the model. mos: how natural it sounds as Gradium made it (UTMOS, a speech-quality model, over the same six
// lines): it sets the order a kind is cast in, and which voices are moved toward natural when packing (talk-pack.mjs
// natural()). lang: the accent it speaks English in: en-GB and en-US, and English as a French, German,
// Spanish, Mexican or Brazilian speaker says it (en-FR, en-DE, en-ES, en-MX, en-BR), cast after the others or when
// asked for. Gradium's other models' voices (phonon-40m and up) are for non-commercial use only: never these.
export const TALK_CREDIT = 'Phonon voices by Gradium (gradium/phonon-voices, Apache 2.0)';
export const TALK_VOICES = [
  // English (UK)
  { name: 'maeve', id: '6PWnV0Nq4wu7RVBT', kind: 'woman', hz: 177, mos: 4.38, lang: 'en-GB' },
  { name: 'freya', id: 'GgfEkEJtxZR7gnpy', kind: 'woman', hz: 197, mos: 4.22, lang: 'en-GB' },
  { name: 'pippa', id: 'uem82D50GRv2Dwma', kind: 'woman', hz: 229, mos: 4.44, lang: 'en-GB' },
  { name: 'elodie_rose', id: 'y9bQqIDnyxwqK01t', kind: 'woman', hz: 197, mos: 4.34, lang: 'en-GB' },
  { name: 'imogen', id: 'gDT1nz7Ie36ZhL-C', kind: 'woman', hz: 197, mos: 4.38, lang: 'en-GB' },
  { name: 'lottie', id: 'm9MxpY6IUGXtWp76', kind: 'woman', hz: 219, mos: 4.27, lang: 'en-GB' },
  { name: 'bryony', id: 'gfP44RlHwr2kEwk7', kind: 'woman', hz: 185, mos: 4.21, lang: 'en-GB' },
  { name: 'alfie', id: 'X6NceqF285Gr04gb', kind: 'man', hz: 132, mos: 4.27, lang: 'en-GB' },
  { name: 'hugh', id: 'YyKcxPG7iIgS3jsK', kind: 'man', hz: 123, mos: 4.28, lang: 'en-GB' },
  { name: 'edwin', id: 'zUCxzrOrugTSis03', kind: 'man', hz: 141, mos: 4.25, lang: 'en-GB' },
  { name: 'spencer', id: 'JOW0vchyswkQUMDS', kind: 'man', hz: 122, mos: 4.22, lang: 'en-GB' },
  { name: 'toby', id: 'dME3IWyZBvmh1n1q', kind: 'man', hz: 137, mos: 4.30, lang: 'en-GB' },
  { name: 'teddy', id: 'Zn7g6NxLqXlJb7Qi', kind: 'man', hz: 152, mos: 4.27, lang: 'en-GB' },
  // English (US)
  { name: 'zoey', id: 'NbpkqMVS3CJeq2j8', kind: 'woman', hz: 196, mos: 4.43, lang: 'en-US' },
  { name: 'juniper', id: 'NIWIOv5vTi5eRMj8', kind: 'woman', hz: 181, mos: 4.16, lang: 'en-US' },
  { name: 'everly', id: 'vjFyp2BcCyTlUmYb', kind: 'woman', hz: 192, mos: 4.32, lang: 'en-US' },
  { name: 'harper', id: '4SZHfMpw-p46Ywgs', kind: 'woman', hz: 199, mos: 4.38, lang: 'en-US' },
  { name: 'hadley', id: 'bXwrkHhURL1VFJdG', kind: 'woman', hz: 193, mos: 4.44, lang: 'en-US' },
  { name: 'delia', id: 'nGzMHMPAWGaJFHOo', kind: 'woman', hz: 196, mos: 4.33, lang: 'en-US' },
  { name: 'easton', id: 'LMDIYE0Oa377Qh6Z', kind: 'man', hz: 133, mos: 4.27, lang: 'en-US' },
  { name: 'micah', id: '40QrMVgAxFiUnP9f', kind: 'man', hz: 118, mos: 4.34, lang: 'en-US' },
  { name: 'trevor', id: '0zLApsZfVLLNaEGl', kind: 'man', hz: 132, mos: 4.38, lang: 'en-US' },
  { name: 'russell', id: '_6Aslh2DxfmnRLmP', kind: 'man', hz: 130, mos: 4.41, lang: 'en-US' },
  { name: 'preston', id: 'qIxlZ7Ei8KvWlyQH', kind: 'man', hz: 111, mos: 4.30, lang: 'en-US' },
  { name: 'miles', id: 'd9XCyhjo4JhkHF1d', kind: 'man', hz: 132, mos: 4.29, lang: 'en-US' },
  // French
  { name: 'noemie', id: 'FXxJ9mANRq6BCTX5', kind: 'woman', hz: 215, mos: 4.29, lang: 'en-FR' },
  { name: 'coralie', id: 'ZeSg853xFACESHHI', kind: 'woman', hz: 219, mos: 4.14, lang: 'en-FR' },
  { name: 'tiphaine', id: '0fvH6XAKvA748v2v', kind: 'woman', hz: 201, mos: 4.32, lang: 'en-FR' },
  { name: 'maelys', id: 's048cR1l2Jmu4k3B', kind: 'woman', hz: 210, mos: 4.39, lang: 'en-FR' },
  { name: 'orianne', id: 'TUk4X11S6UytB3G6', kind: 'woman', hz: 209, mos: 4.31, lang: 'en-FR' },
  { name: 'solene', id: 'YhIHaAfQ0cQPDV9R', kind: 'woman', hz: 256, mos: 4.18, lang: 'en-FR' },
  { name: 'ninon', id: 'qtPlUYAZ4EJDuWMm', kind: 'woman', hz: 236, mos: 3.98, lang: 'en-FR' },
  { name: 'lilou', id: '4iKxBtHBRzr1YOph', kind: 'woman', hz: 208, mos: 4.40, lang: 'en-FR' },
  { name: 'helene', id: 'Vvakv7iWZCUrBooR', kind: 'woman', hz: 198, mos: 4.22, lang: 'en-FR' },
  { name: 'augustin', id: 'Tek4tJXiX6_yvXq7', kind: 'man', hz: 132, mos: 4.39, lang: 'en-FR' },
  { name: 'arnaud', id: 'aXMVwiUhITMrwPzd', kind: 'man', hz: 122, mos: 4.18, lang: 'en-FR' },
  { name: 'jules', id: 'YKeBw3OV1RgpdhLh', kind: 'man', hz: 111, mos: 4.38, lang: 'en-FR' },
  { name: 'baptiste', id: 'rqqeErpASHVQXHDd', kind: 'man', hz: 118, mos: 3.79, lang: 'en-FR' },
  { name: 'lucien', id: 'LIv4NaG8ay4Mhqtd', kind: 'man', hz: 108, mos: 4.05, lang: 'en-FR' },
  { name: 'marius', id: 'biuhvu17TxVKOcyy', kind: 'man', hz: 103, mos: 4.34, lang: 'en-FR' },
  // German
  { name: 'nele', id: '2A2fFf8SkDEJ8nzx', kind: 'woman', hz: 209, mos: 4.35, lang: 'en-DE' },
  { name: 'jette', id: '4Mn9VfG2wsLLEzi5', kind: 'woman', hz: 224, mos: 4.21, lang: 'en-DE' },
  { name: 'annika', id: 'p6Uutkyi3j2iNAUu', kind: 'woman', hz: 208, mos: 4.36, lang: 'en-DE' },
  { name: 'jule', id: 'MxhgvuHuUER7qjmL', kind: 'woman', hz: 224, mos: 4.25, lang: 'en-DE' },
  { name: 'lotta', id: 'MOrDPn052KUlnKXk', kind: 'woman', hz: 228, mos: 4.30, lang: 'en-DE' },
  { name: 'josefine', id: 'yadpmqsHVrYC0NJp', kind: 'woman', hz: 202, mos: 4.33, lang: 'en-DE' },
  { name: 'svea', id: 'Adoh4wA9tp5QXJi9', kind: 'woman', hz: 232, mos: 4.22, lang: 'en-DE' },
  { name: 'anton', id: '3ZKKapPOvuWFcw9f', kind: 'man', hz: 109, mos: 4.31, lang: 'en-DE' },
  { name: 'mirko', id: 'Xn9xDzqSSr4xGTNg', kind: 'man', hz: 147, mos: 4.39, lang: 'en-DE' },
  { name: 'mats', id: 'Kf5m22mROozoMWj3', kind: 'man', hz: 111, mos: 4.38, lang: 'en-DE' },
  { name: 'henrik', id: 'yyS1KYWs6mXoEw7D', kind: 'man', hz: 113, mos: 4.36, lang: 'en-DE' },
  { name: 'leon', id: '20zdyYrQPzKlCwkk', kind: 'man', hz: 144, mos: 4.33, lang: 'en-DE' },
  { name: 'mika', id: 'R3uU1GTAZJotUhUs', kind: 'man', hz: 135, mos: 4.18, lang: 'en-DE' },
  // Spanish (Spain)
  { name: 'noa', id: 'b6FvJAiokjdqIti4', kind: 'woman', hz: 214, mos: 4.41, lang: 'en-ES' },
  { name: 'lucia_sol', id: '3p0eIGbkmny71GlA', kind: 'woman', hz: 196, mos: 4.08, lang: 'en-ES' },
  { name: 'candela', id: 'c9wqBDmQiBie5q6Y', kind: 'woman', hz: 198, mos: 4.29, lang: 'en-ES' },
  { name: 'celia', id: 'rmLBOdHrfkFym9MM', kind: 'woman', hz: 217, mos: 4.33, lang: 'en-ES' },
  { name: 'alba', id: 'u2UscyAnHilpiwmf', kind: 'woman', hz: 210, mos: 4.20, lang: 'en-ES' },
  { name: 'alicia', id: '4701YgRXjkBcg6sL', kind: 'woman', hz: 195, mos: 4.29, lang: 'en-ES' },
  { name: 'nerea', id: 'EQcQFGkYfMn5YJgx', kind: 'woman', hz: 210, mos: 4.25, lang: 'en-ES' },
  { name: 'marcos', id: 'jvPx8j8zLGQ3utZz', kind: 'man', hz: 154, mos: 4.40, lang: 'en-ES' },
  { name: 'borja', id: 'tIjCgP8v3RY8UpgM', kind: 'man', hz: 123, mos: 4.15, lang: 'en-ES' },
  { name: 'iker', id: 't-_TS1e-0GzDAX02', kind: 'man', hz: 127, mos: 4.39, lang: 'en-ES' },
  { name: 'nuno', id: 'fghJGlv90qu8OJ36', kind: 'man', hz: 109, mos: 4.22, lang: 'en-ES' },
  { name: 'izan', id: 'Ejb29qHnSOK0cIHY', kind: 'man', hz: 164, mos: 3.94, lang: 'en-ES' },
  { name: 'guillermo', id: 'FaLVVqpFQcDOtq45', kind: 'man', hz: 107, mos: 4.19, lang: 'en-ES' },
  // Spanish (Mexico)
  { name: 'rebeca', id: 'Sx8m6WdXBG06zwZT', kind: 'woman', hz: 227, mos: 4.17, lang: 'en-MX' },
  { name: 'regina', id: 's58clrg2fe0MO7Y-', kind: 'woman', hz: 219, mos: 4.42, lang: 'en-MX' },
  { name: 'danae', id: 'evfxKSxpDIhmsNoq', kind: 'woman', hz: 248, mos: 4.33, lang: 'en-MX' },
  { name: 'azucena', id: 'KJpIQlbYrZPA4aLq', kind: 'woman', hz: 216, mos: 4.34, lang: 'en-MX' },
  { name: 'jimena', id: 'qG5BXOJYrKEnXLIX', kind: 'woman', hz: 219, mos: 4.17, lang: 'en-MX' },
  { name: 'ximena', id: 'VDwnGxAo68C8U8vC', kind: 'woman', hz: 221, mos: 4.28, lang: 'en-MX' },
  { name: 'lalo', id: 'F05gqkzX7WhKVpSL', kind: 'man', hz: 189, mos: 4.27, lang: 'en-MX' },
  { name: 'aldo', id: 'ax7dW1XB0eiMfHgO', kind: 'man', hz: 182, mos: 3.93, lang: 'en-MX' },
  { name: 'yael', id: 'ALczEazoF4n6PmGl', kind: 'man', hz: 168, mos: 4.25, lang: 'en-MX' },
  { name: 'ulises', id: 'G5HLUsQd659UtRe7', kind: 'man', hz: 143, mos: 4.12, lang: 'en-MX' },
  { name: 'leonel', id: 'BkuASiOJRrJEB5qA', kind: 'man', hz: 158, mos: 4.37, lang: 'en-MX' },
  { name: 'nico', id: 'PwgPEaweQILZdGc4', kind: 'man', hz: 146, mos: 3.98, lang: 'en-MX' },
  // Portuguese (Brazil)
  { name: 'manuela_lu', id: 'KgC2Nqnjj48NUiyV', kind: 'woman', hz: 257, mos: 4.20, lang: 'en-BR' },
  { name: 'isadora', id: 'CtNvKUUMrx1h56ih', kind: 'woman', hz: 223, mos: 4.40, lang: 'en-BR' },
  { name: 'debora', id: 'K8mj96kYHMy8q3Hb', kind: 'woman', hz: 220, mos: 4.42, lang: 'en-BR' },
  { name: 'rafaela', id: '6k6cRt7QJfm5ChrH', kind: 'woman', hz: 223, mos: 4.37, lang: 'en-BR' },
  { name: 'clarice', id: 'sGCMzFIA53ppIngM', kind: 'woman', hz: 246, mos: 3.77, lang: 'en-BR' },
  { name: 'flavia', id: 'gOc90Rjmv5CobHCj', kind: 'woman', hz: 253, mos: 4.21, lang: 'en-BR' },
  { name: 'davi', id: 'NuUr_x5V90hSHzCJ', kind: 'man', hz: 149, mos: 4.34, lang: 'en-BR' },
  { name: 'igor', id: 'l7520SIXi14iEamd', kind: 'man', hz: 151, mos: 4.34, lang: 'en-BR' },
  { name: 'kaua', id: '6HftnVU1XqVBJS8t', kind: 'man', hz: 161, mos: 4.19, lang: 'en-BR' },
  { name: 'vitor', id: 'mWgyMRkFED70QxQv', kind: 'man', hz: 178, mos: 4.34, lang: 'en-BR' },
  { name: 'otavio', id: 'JYtmeaysoaR0Wybf', kind: 'man', hz: 109, mos: 4.07, lang: 'en-BR' },
  { name: 'marcelo', id: 'qDeAnE4L4bk0BRz1', kind: 'man', hz: 156, mos: 4.18, lang: 'en-BR' },
  // Characters (Gradium Voice Design)
  { name: 'captain_silas_blackwater', id: 'xPDpsV3F592srkjA', kind: 'character', hz: 96, mos: 3.78, lang: 'en' },
  { name: 'morwenna_of_the_deep', id: 'nOykTmcH9ydsGGIc', kind: 'character', hz: 154, mos: 3.97, lang: 'en' },
  { name: 'old_mortlake', id: 'lX3LavMNdlIbgEHH', kind: 'character', hz: 87, mos: 3.98, lang: 'en' },
  { name: 'azgorath', id: 'dGyGDKo2osj7h3s7', kind: 'character', hz: 82, mos: 3.76, lang: 'en' },
  { name: 'fennick_the_young_elf', id: 'cXoIXJ2llS8S0WOW', kind: 'character', hz: 137, mos: 4.18, lang: 'en' },
  { name: 'the_thing_under_the_stairs', id: 'GXaSqMEmOg12OIYb', kind: 'character', hz: 81, mos: 3.99, lang: 'en' },
  { name: 'vyrmathrax_the_ancient', id: 'xO8xQo3BrB8FuI6J', kind: 'character', hz: 82, mos: 3.93, lang: 'en' },
  { name: 'grub_the_ogre', id: 'cYtsRSxV5q9IMehn', kind: 'character', hz: 147, mos: 4.05, lang: 'en' },
  { name: 'master_aldric', id: 'gSgG5Tor0GPEnqzC', kind: 'character', hz: 147, mos: 4.02, lang: 'en' },
  { name: 'the_snow_queen', id: 'NIWoEurJHMJjyUTe', kind: 'character', hz: 187, mos: 4.34, lang: 'en' },
  { name: 'sir_bramwell', id: 'y2eiKxtQo2B67deU', kind: 'character', hz: 119, mos: 4.32, lang: 'en' },
  { name: 'fairy_godmother', id: 'QXNr0SvkukLB4wPq', kind: 'character', hz: 177, mos: 4.08, lang: 'en' },
];

export const TALK_ABOUT = 'Phonon 31M en by Gradium (Apache 2.0; built on Pocket TTS by Kyutai), run in the app in plain JavaScript with its own decoder; its 102 voices by Gradium (Apache 2.0)';

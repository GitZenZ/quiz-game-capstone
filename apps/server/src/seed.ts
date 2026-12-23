import { difficulties, questionInput } from '@quiz/shared'
import { db } from './db.js'
import { fingerprint } from './bank.js'

// Each group has an easy, medium, and hard section separated by a blank line.
const starter: Record<string, { topic: string; rows: string }> = {
  'General Knowledge': { topic: 'World Facts', rows: `
What is the capital of Japan?|Tokyo|Osaka|Kyoto|Seoul|Tokyo has served as Japan's capital since the Meiji era.|The name means eastern capital.
Which is the largest ocean?|Pacific|Atlantic|Indian|Arctic|The Pacific is the largest ocean by surface area.|It borders both Asia and the Americas.
Which country is home to the city of Cairo?|Egypt|Morocco|Jordan|Greece|Cairo is the capital of Egypt.|The city stands along the Nile.
Which country contains the city of Barcelona?|Spain|Italy|France|Portugal|Barcelona is the capital of the Spanish region of Catalonia.|It lies on the Mediterranean coast.

Which city sits on both sides of the Bosphorus?|Istanbul|Athens|Rome|Lisbon|The Bosphorus splits Istanbul between Europe and Asia.|The city was formerly called Constantinople.
What is the currency of South Korea?|Won|Yen|Baht|Ringgit|The won is South Korea's official currency.|Its currency code is KRW.
The Andes lie primarily along the western edge of South America.|True|False|The range extends along the Pacific side of the continent.|Think of Chile and Peru.
Which river runs through Budapest?|Danube|Rhine|Seine|Rhône|The Danube divides the historic districts of Buda and Pest.|It flows toward the Black Sea.

Which modern country was formerly called Abyssinia?|Ethiopia|Somalia|Eritrea|Sudan|Abyssinia is a historical name for Ethiopia.|Addis Ababa is its capital.
Which strait separates the Malay Peninsula from Sumatra?|Malacca|Hormuz|Gibraltar|Bering|The Strait of Malacca is a major route between the Indian and Pacific oceans.|Its name matches a historical port in Malaysia.
Which country has both Portuguese and Tetum as official languages?|Timor-Leste|Mozambique|Angola|Cape Verde|Timor-Leste recognizes Tetum and Portuguese as official languages.|It shares an island with Indonesia.
Which country contains the city of Samarkand?|Uzbekistan|Kazakhstan|Azerbaijan|Turkmenistan|Samarkand is a city in Uzbekistan and a historic Silk Road center.|Its national capital is Tashkent.` },
  'Computer Science & Technology': { topic: 'Computing Fundamentals', rows: `
What does CPU stand for?|Central Processing Unit|Control Power Unit|Computer Program Utility|Central Pixel Unit|The CPU executes instructions and performs calculations.|The P refers to processing.
Which file extension commonly identifies a JavaScript source file?|.js|.png|.docx|.zip|JavaScript files usually use .js or a related module extension.|It is formed from the language's initials.
HTML describes the structure of a web page.|True|False|HTML elements organize page content into a document structure.|Headings and paragraphs are examples of its elements.
What does RAM stand for?|Random Access Memory|Read And Manage|Rapid Archive Module|Remote Application Mode|Random Access Memory stores data needed by running software.|The last letter stands for memory.

Which data structure follows last in, first out?|Stack|Queue|Tree|Graph|A stack removes the item added most recently.|Think of the top plate in a pile.
What does an SQL JOIN combine?|Rows from related tables|Two programming languages|Two databases into a file|Only a table's column names|A JOIN combines rows using a relationship or condition.|Think of matching foreign keys.
Which protocol adds TLS protection to HTTP connections?|HTTPS|FTP|SMTP|DNS|HTTPS uses TLS to protect HTTP traffic in transit.|Look for the secure web URL prefix.
What type of Git operation combines changes from two branches?|Merge|Init|Status|Clone|A Git merge incorporates changes from another branch into the current branch.|It can create a commit with two parents.

What is the time complexity of binary search on a sorted array?|O(log n)|O(n)|O(n²)|O(1)|Each comparison discards roughly half the remaining range.|Count how many times you can halve n.
Which normal form specifically removes transitive dependencies of non-key attributes on a key?|Third normal form|First normal form|Second normal form|Boyce-Codd normal form only|The usual 3NF requirement rules out this dependency pattern.|It comes after addressing partial dependencies.
Which property of an ACID transaction means committed changes survive a crash?|Durability|Isolation|Atomicity|Consistency|Durability requires committed effects to persist despite failures.|Think of what the D stands for.
What does the TCP three-way handshake begin with?|SYN|ACK|FIN|RST|A client typically sends a SYN segment to initiate a TCP connection.|It synchronizes sequence numbers.` },
  'Mathematics & Logical Reasoning': { topic: 'Numbers and Logic', rows: `
What is 12 multiplied by 8?|96|86|88|108|Twelve groups of eight give 96.|Separate 12 into 10 and 2.
Which of these numbers is prime?|13|21|27|33|Thirteen has only two positive divisors.|The other choices are divisible by three.
An equilateral triangle has three equal sides.|True|False|An equilateral triangle is defined by equal side lengths.|Equi means equal.
What is ten percent of fifty?|5|10|15|20|Ten percent means one tenth, so divide fifty by ten.|Convert ten percent to 0.1.

What is the probability of rolling a six on a fair six-sided die?|1/6|1/2|1/3|1/12|Exactly one of six equally likely outcomes is a six.|Count favorable and possible faces.
What is the slope of y = 3x − 7?|3|−7|7|−3|The coefficient of x is the slope of the line.|Use the coefficient rather than the intercept.
What is the median of 3, 5, 7, 9, 16?|7|5|8|9|The third value is the middle of the five ordered values.|Look at the center of the list.
What is the area of a circle with radius 3?|9π|6π|3π|18π|The circle area formula πr² gives 9π.|Square the radius.

How many unordered pairs can be formed from eight distinct items?|28|16|56|64|There are 8 × 7 ordered pairs, and each unordered pair is counted twice.|Divide the ordered count by two.
Which is the derivative of ln(x) for x > 0?|1/x|x|ln(x)/x|eˣ|The natural logarithm differentiates to the reciprocal function.|It decreases as x increases.
What is the sum of the infinite series 1/2 + 1/4 + 1/8 + …?|1|2|1/2|The series diverges|Its geometric sum is (1/2)/(1 − 1/2) = 1.|Every term is half the previous term.
How many nonempty subsets does a set with six distinct elements have?|63|36|64|32|Each element is included or excluded, giving 64 subsets including the empty set.|Count all subsets and subtract one.` },
  Science: { topic: 'Physical and Natural Science', rows: `
Which planet is known as the Red Planet?|Mars|Mercury|Saturn|Venus|Iron oxides give the Martian surface its reddish color.|Its two moons are Phobos and Deimos.
Which gas makes up most of Earth's atmosphere?|Nitrogen|Oxygen|Carbon dioxide|Helium|Nitrogen makes up about 78 percent of the atmosphere.|Its chemical symbol is N.
Sound travels through a vacuum.|False|True|Sound requires a medium whose particles can transmit vibrations.|Think about particles carrying a pressure wave.
Which force draws objects toward Earth’s surface?|Gravity|Magnetism|Friction|Buoyancy|Gravity attracts masses toward Earth’s center.|It also explains the orbit of the Moon.

What is the SI unit of electric current?|Ampere|Volt|Ohm|Watt|An ampere measures charge flow per unit time.|Its symbol is A.
Which organelle is commonly associated with ATP production in eukaryotic cells?|Mitochondrion|Golgi apparatus|Lysosome|Nucleus|Mitochondria generate much of a cell's ATP through respiration.|This organelle is often called a cell's powerhouse.
What process directly changes a solid into a gas?|Sublimation|Condensation|Fusion|Deposition|Sublimation bypasses the liquid phase.|Dry ice is an example.
What quantity does a light-year measure?|Distance|Time|Energy|Mass|A light-year is the distance light travels in one year in a vacuum.|Think of speed multiplied by time.

Which electromagnetic radiation has the shortest wavelength among these options?|Gamma rays|Microwaves|Visible light|Infrared|Gamma rays are higher frequency and shorter wavelength than the other options.|Higher photon energy means a shorter wavelength.
In what direction does the induced current act under Lenz's law?|It opposes the change in magnetic flux|It amplifies the change in flux|It always flows clockwise|It always follows the electric field of the source|The induced effect acts against the change that produced it.|Consider conservation of energy.
Which element has atomic number 74?|Tungsten|Titanium|Tantalum|Tin|Tungsten has 74 protons and the symbol W.|Its symbol comes from wolfram.
Which component of a solar cell creates the electric field for separating charge carriers?|Semiconductor junction|Glass cover|Metal frame|Plastic backsheet|A semiconductor junction provides the internal electric field in a conventional solar cell.|Look for where differently doped regions meet.` },
  Sports: { topic: 'Rules and Events', rows: `
How many players per team start a standard football match?|11|7|9|12|A conventional football team starts with eleven players.|Include the goalkeeper.
Which sport uses a shuttlecock?|Badminton|Tennis|Squash|Table tennis|Badminton players hit a feathered or synthetic shuttlecock across a net.|It is played with lightweight rackets.
A cricket over normally consists of six legal deliveries.|True|False|Wides and no-balls do not count toward the six legal deliveries.|Count legal balls only.
Which sport uses a hoop and backboard?|Basketball|Baseball|Volleyball|Cricket|A basketball team scores by shooting the ball through the hoop.|Players dribble the ball up the court.

Which tennis tournament is played on clay at Roland-Garros?|French Open|Australian Open|Wimbledon|US Open|Roland-Garros is the Paris venue for the French Open.|The tournament is held in France.
What is a score of zero called in tennis?|Love|Ace|Let|Deuce|Love is the traditional term for zero in tennis scoring.|Think of the familiar call fifteen–love.
Which sport awards the Stanley Cup?|Ice hockey|Baseball|Basketball|Rugby union|The Stanley Cup is awarded to the NHL playoff champion.|Think of a rink.
How many points is a try worth in rugby union before the conversion?|5|3|2|7|A try is worth five points, with two more possible for the conversion.|Separate the try from the kick that follows.

Which discipline opens an Olympic triathlon?|Swimming|Running|Cycling|Rowing|Athletes swim first, then cycle, then run.|Think of the order of the two transitions.
How many hurdles does each runner clear in the Olympic 400-meter hurdles?|10|8|12|15|Ten hurdles are placed along the lap.|The finishing straight begins after most hurdles have been cleared.
What is the highest possible checkout with three darts in standard 501?|170|180|167|160|Two triple twenties followed by a bullseye total 170.|The final dart must hit a double or a bullseye.
Which fencing weapon allows hits on the entire body and has no right-of-way rule?|Épée|Foil|Sabre|Quarterstaff|Épée permits the entire body as a target and allows double touches within its timing window.|Its target area is broader than the other two Olympic weapons.` },
  'Entertainment & Pop Culture': { topic: 'Film, Music and Games', rows: `
Which instrument has black and white keys?|Piano|Violin|Trumpet|Flute|A piano is played using a keyboard of black and white keys.|It can play melody and harmony at the same time.
What is the name for the text shown for dialogue on screen?|Subtitles|Credits|Storyboards|Posters|Subtitles display dialogue in text, often in a different language.|They usually appear near the bottom of the screen.
A soundtrack can contain both songs and an instrumental score.|True|False|Soundtracks may include original score alongside licensed or original songs.|Think of all the music heard in a film.
Which word names a short promotional video for an upcoming film?|Trailer|Reel case|Score|Caption|A trailer previews a film with clips and other promotional footage.|It often plays before the featured movie.

Which director made the animated film Spirited Away?|Hayao Miyazaki|Makoto Shinkai|Akira Kurosawa|Satoshi Kon|Spirited Away was directed by Hayao Miyazaki at Studio Ghibli.|He also directed My Neighbor Totoro.
What does an NPC refer to in a video game?|Non-player character|New plot chapter|Networked player checkpoint|Normal play condition|An NPC is a character controlled by the game.|The term contrasts with player-controlled character.
Which instrument is associated with Ravi Shankar?|Sitar|Sarod|Tabla|Flute|Ravi Shankar was internationally known for playing the sitar.|It is a plucked string instrument.
What is a cameo in a film?|A brief appearance|A long camera take|An uncredited soundtrack|A scene change|A cameo is a brief appearance, often by a recognizable person.|Think of a small guest role.

Which film won the first Academy Award for Animated Feature?|Shrek|Toy Story|Spirited Away|Finding Nemo|Shrek won the inaugural award in 2002.|The title character is an ogre.
What term describes music whose source exists within the story world?|Diegetic music|Foley|Underscore|Leitmotif|Characters can hear diegetic music such as a song playing on their radio.|The source is within the scene.
Which editing effect links two subjects through a similar visual form?|Graphic match|Jump cut|Dissolve|Shot reverse shot|A graphic match connects shots through a visual resemblance.|Think of the shape carried across the cut.
Which scale degree usually forms the root of the dominant chord?|Fifth|First|Second|Fourth|The dominant triad is built on the fifth degree of a diatonic scale.|Count up from the tonic.` },
  'Literature & Language': { topic: 'Reading and Grammar', rows: `
Who wrote Romeo and Juliet?|William Shakespeare|Charles Dickens|Jane Austen|George Orwell|Romeo and Juliet is a tragedy by William Shakespeare.|He also wrote Hamlet.
Which word is a noun?|River|Swiftly|Blueish|Under|River names a thing and is therefore a noun.|Identify the word for a natural feature.
A synonym has a similar meaning to another word.|True|False|Synonyms share a meaning or have closely related meanings.|Antonyms have opposite meanings.
Which word is a verb?|Laugh|Greenish|Rapidly|Often|Laugh describes an action and can be used as a verb.|Look for something a person can do.

What is a comparison using like or as called?|Simile|Alliteration|Hyperbole|Oxymoron|A simile makes a comparison with like or as.|As brave as a lion is an example.
Who wrote Pride and Prejudice?|Jane Austen|Virginia Woolf|Mary Shelley|George Eliot|Jane Austen wrote the novel featuring Elizabeth Bennet.|The author also wrote Emma.
What is repeated initial consonant sound called?|Alliteration|Metonymy|Onomatopoeia|Assonance|Alliteration repeats consonant sounds near the start of nearby words.|Think of wild winds whistle.
Which novel begins with the line Call me Ishmael?|Moby-Dick|Treasure Island|Great Expectations|The Odyssey|Ishmael narrates Herman Melville’s novel Moby-Dick.|The story concerns a white whale.

Which meter usually has five iambs in each line?|Iambic pentameter|Trochaic tetrameter|Anapestic trimeter|Dactylic hexameter|Pentameter means five metrical feet, each an iamb here.|Penta means five.
Which figure of speech uses a part to stand for the whole?|Synecdoche|Apostrophe|Litotes|Anaphora|In all hands on deck, hands represent whole people.|Consider sailors referred to by a body part.
Which author wrote Things Fall Apart?|Chinua Achebe|Wole Soyinka|Ngũgĩ wa Thiong'o|Ben Okri|Chinua Achebe's novel follows Okonkwo and his community.|The writer was from Nigeria.
Which poetic form typically has fourteen lines?|Sonnet|Haiku|Limerick|Couplet|Traditional sonnets contain fourteen lines.|Shakespeare wrote a famous sequence of them.` },
  'Business & Economics': { topic: 'Markets and Finance', rows: `
What is revenue before expenses are deducted?|Income from sales|Profit after tax|Money owed to suppliers|Value of equipment|Revenue refers to income from business activities such as sales.|Start with the money a business takes in.
What is a budget used to plan?|Income and spending|Only employee titles|Weather patterns|Only inventory colors|A budget forecasts how much money comes in and goes out.|Consider monthly rent and income together.
An asset is a resource owned or controlled by a business.|True|False|An asset is a resource expected to provide economic benefit.|Cash and equipment are examples.
What is the amount left after deducting expenses from revenue?|Profit|Debt|Inventory|Market share|Profit is the excess of revenue over expenses.|Subtract the business’s costs.

What is a general rise in prices called?|Inflation|Deflation|Depreciation|Diversification|Inflation is an increase in the general price level.|Purchasing power usually falls.
What does a balance sheet show at a particular date?|Assets, liabilities, and equity|Only sales since the prior year|Only cash receipts|Daily share price changes|A balance sheet gives a snapshot of financial position.|Look for the elements of the accounting equation.
What is opportunity cost?|Value of the best forgone alternative|Total historical expense|Price paid by the last buyer|Every possible alternative added together|Opportunity cost captures what was sacrificed by making a choice.|Consider the best option you gave up.
Which term describes the liability due to a supplier for a credit purchase?|Accounts payable|Accounts receivable|Retained earnings|Prepaid expense|Accounts payable records amounts owed to suppliers.|The company has yet to pay the invoice.

What does a price elasticity of demand magnitude above one imply?|Quantity changes proportionally more than price|Quantity is fixed|Revenue is always unchanged|Price changes proportionally more than quantity|Elastic demand responds by a larger percentage than the price change.|Compare percentage changes.
Which measure discounts future cash flows and subtracts the initial outlay?|Net present value|Gross margin|Book value|Current ratio|Net present value compares discounted inflows with the costs of an investment.|The method uses a discount rate.
Which market structure has a single seller and many buyers?|Monopoly|Monopsony|Oligopoly|Perfect competition|A monopoly has one supplier in the defined market.|Focus on the seller side.
What is the contribution margin per unit?|Selling price minus variable cost per unit|Revenue minus total liabilities|Selling price minus fixed costs per unit|The cost of financing inventory|The contribution margin is the amount available per unit to cover fixed costs and profit.|Subtract only costs that vary with output.` },
  'Indian Culture & Heritage': { topic: 'History and Traditions', rows: `
In which city is the Taj Mahal located?|Agra|Jaipur|Delhi|Lucknow|The Taj Mahal is in Agra on the Yamuna River.|This city also has a famous red fort.
Which festival is often called the festival of lights?|Diwali|Holi|Onam|Baisakhi|Diwali celebrations often feature lamps and lights.|Its name is associated with a row of lamps.
The classical dance Bharatanatyam originated in Tamil Nadu.|True|False|Bharatanatyam developed in Tamil Nadu.|Think of southern India.
Which state is associated with the Onam festival?|Kerala|Gujarat|Punjab|Rajasthan|Onam is a major harvest festival in Kerala.|The state faces the Arabian Sea in southern India.

Which dynasty built the Brihadisvara Temple at Thanjavur?|Chola|Gupta|Maurya|Kushan|Rajaraja I of the Chola dynasty commissioned the temple.|The dynasty had a strong maritime presence.
Which state is most closely associated with Sattriya dance?|Assam|Kerala|Odisha|Punjab|Sattriya developed within religious institutions known as sattras in Assam.|Look to the Brahmaputra valley.
The Ajanta Caves are principally associated with which religion?|Buddhism|Jainism|Sikhism|Zoroastrianism|Ajanta's caves include Buddhist monasteries and worship halls.|Many paintings depict Jataka stories.
In which city is the Gateway of India monument?|Mumbai|Kolkata|Chennai|Hyderabad|The Gateway of India stands on the waterfront in Mumbai.|It faces Mumbai Harbour.

Which text on statecraft is traditionally attributed to Kautilya?|Arthashastra|Natyashastra|Charaka Samhita|Meghaduta|The Arthashastra discusses governance, finance, and statecraft.|Its title includes a term often associated with wealth.
Which ruler commissioned the original Great Stupa at Sanchi?|Ashoka|Samudragupta|Harsha|Kanishka|The original stupa was commissioned by the Mauryan ruler Ashoka.|Think of the ruler associated with the Kalinga War.
Which Harappan site is noted for the Great Bath?|Mohenjo-daro|Lothal|Kalibangan|Rakhigarhi|The Great Bath was excavated at Mohenjo-daro.|Its name is commonly translated as mound of the dead.
Which script appears in most of Ashoka’s major rock edicts across the Indian subcontinent?|Brahmi|Devanagari|Gurmukhi|Sharada|Most of the edicts use Brahmi, with other scripts used in parts of the northwest.|The script is an ancestor of many South Asian scripts.` },
  'Environment & Nature': { topic: 'Ecology and Conservation', rows: `
What do bees carry between flowers that helps plants reproduce?|Pollen|Sap|Bark|Salt|Bees carry pollen, allowing some plants to be fertilized.|It is often visible as fine yellow grains.
Which habitat is characterized by very low rainfall?|Desert|Rainforest|Mangrove|Wetland|Deserts receive very little precipitation.|Temperature can vary greatly in this habitat.
Solar energy is renewable.|True|False|Solar energy comes from sunlight and is naturally replenished.|Consider whether generating electricity uses up sunlight.
What is the process by which green plants use light to make sugars?|Photosynthesis|Respiration|Erosion|Pollination|Photosynthesis uses light energy, carbon dioxide, and water to produce sugars.|The first part of the word means light.

What describes all populations living and interacting in a given area?|Community|Species|Individual|Biome|A community includes different populations that live together.|An ecosystem also includes nonliving factors.
Which gas contributes most to human-driven warming among these choices?|Carbon dioxide|Nitrogen|Oxygen|Argon|Human emissions of carbon dioxide are a leading driver of current warming.|Burning fossil fuels releases this gas.
What is the primary role of decomposers?|Break down dead organic matter|Produce light|Remove all oxygen|Fix all carbon directly|Decomposers recycle nutrients by breaking down dead material.|Fungi and many bacteria perform this role.
What landform commonly develops when a river deposits sediment at its mouth?|Delta|Gorge|Dune|Glacier|A delta forms when a river deposits sediment where its flow slows near a body of water.|Its name refers to a triangular Greek letter.

Excess nitrogen and phosphorus in water most directly cause what process?|Eutrophication|Desertification|Bioaccumulation|Salinization|Nutrient enrichment can cause algal blooms and oxygen depletion.|Think of fertilizer washed into a lake.
What term describes increasing contaminant concentration at higher trophic levels?|Biomagnification|Succession|Carbon fixation|Infiltration|Persistent contaminants can become more concentrated as predators eat contaminated prey.|Compare prey with predators in the same food chain.
What is an ecological transition area between two communities called?|Ecotone|Monoculture|Aquifer|Estuary only|An ecotone is the transition between adjoining ecological communities.|A woodland edge can be one example.
Which process converts atmospheric nitrogen into biologically available compounds?|Nitrogen fixation|Denitrification|Transpiration|Methanogenesis|Nitrogen fixation converts atmospheric nitrogen into compounds such as ammonia.|Some bacteria in legume roots carry out this process.` },
}
let added = 0
for (const [name, entry] of Object.entries(starter)) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  const category = await db.category.upsert({ where: { slug }, create: { name, slug }, update: {} })
  const topic = await db.topic.upsert({
    where: { categoryId_name: { categoryId: category.id, name: entry.topic } },
    create: { categoryId: category.id, name: entry.topic }, update: {},
  })
  const records = entry.rows.trim().split(/\n\n/).flatMap((section, index) => section.split('\n').map(line => {
    const [prompt, ...rest] = line.split('|')
    const options = rest.slice(0, -2)
    return questionInput.parse({
      prompt, kind: options.length === 2 ? 'boolean' : 'mcq', options, correct: 0,
      difficulty: difficulties[index], explanation: rest.at(-2), hint: rest.at(-1), topicId: topic.id, published: true,
    })
  }))
  // Vary the position of the correct option without changing the source data.
  const data = records.map((question, index) => {
    const shift = (index * 7 + name.length) % question.options.length
    const options = [...question.options.slice(-shift), ...question.options.slice(0, -shift)]
    return { ...question, options: shift ? options : question.options, correct: shift, fingerprint: fingerprint(question.prompt) }
  })
  added += (await db.question.createMany({ data, skipDuplicates: true })).count
}
console.log('Added ' + added + ' starter questions across ' + Object.keys(starter).length + ' categories.')
await db.$disconnect()

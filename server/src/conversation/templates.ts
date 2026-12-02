import type { LanguageCode } from '../../../shared/types';

/**
 * Hand-written, deterministic response templates. Samvok's replies about
 * products, prices and stock are always built from database values inserted
 * into these templates – never generated free-form. Languages without a
 * template are produced by translating the English version (Sarvam only),
 * or shown in English with an honest note.
 */
export type TemplateKey = keyof typeof TEMPLATES;

export const TEMPLATES = {
  greeting: {
    'en-IN': 'Namaste! Welcome to {store}. Ask me about any product, size, price or stock.',
    'hi-IN': 'नमस्ते! {store} में आपका स्वागत है। किसी भी प्रोडक्ट, साइज़, कीमत या स्टॉक के बारे में पूछिए।',
    'ta-IN': 'வணக்கம்! {store} உங்களை வரவேற்கிறது. எந்தப் பொருள், அளவு, விலை அல்லது இருப்பு பற்றியும் கேளுங்கள்.',
  },
  not_found: {
    'en-IN': "Sorry, we don't have {query} right now.",
    'hi-IN': 'माफ़ कीजिए, अभी हमारे पास {query} नहीं है।',
    'ta-IN': 'மன்னிக்கவும், இப்போது எங்களிடம் {query} இல்லை.',
  },
  style_summary: {
    'en-IN': 'Yes, we have the {name} at {price}. Sizes in stock: {sizes}.',
    'hi-IN': 'जी हाँ, हमारे पास {name} है, कीमत {price}। स्टॉक में साइज़: {sizes}।',
    'ta-IN': 'ஆம், எங்களிடம் {name} உள்ளது, விலை {price}. இருப்பில் உள்ள அளவுகள்: {sizes}.',
  },
  options_list: {
    'en-IN': 'We have these options: {list}.',
    'hi-IN': 'हमारे पास ये विकल्प हैं: {list}।',
    'ta-IN': 'எங்களிடம் இந்த விருப்பங்கள் உள்ளன: {list}.',
  },
  none_in_stock: {
    'en-IN': 'Sorry, the {name} is currently out of stock in all sizes.',
    'hi-IN': 'माफ़ कीजिए, {name} अभी किसी भी साइज़ में स्टॉक में नहीं है।',
    'ta-IN': 'மன்னிக்கவும், {name} இப்போது எந்த அளவிலும் இருப்பில் இல்லை.',
  },
  in_stock: {
    'en-IN': 'Yes, the {name} in size {size} is in stock: {stock} available at {price} each.',
    'hi-IN': 'जी हाँ, {name} साइज़ {size} में स्टॉक में है: {stock} पीस उपलब्ध हैं, कीमत {price} प्रति पीस।',
    'ta-IN': 'ஆம், {name} {size} அளவில் இருப்பில் உள்ளது: {stock} உள்ளன, ஒன்றின் விலை {price}.',
  },
  out_of_stock: {
    'en-IN': 'Sorry, the {name} in size {size} is out of stock. Available sizes: {sizes}.',
    'hi-IN': 'माफ़ कीजिए, {name} साइज़ {size} में स्टॉक में नहीं है। उपलब्ध साइज़: {sizes}।',
    'ta-IN': 'மன்னிக்கவும், {name} {size} அளவில் இருப்பில் இல்லை. கிடைக்கும் அளவுகள்: {sizes}.',
  },
  size_not_made: {
    'en-IN': 'We do not have the {name} in size {size}. Available sizes: {sizes}.',
    'hi-IN': '{name} का साइज़ {size} हमारे पास नहीं है। उपलब्ध साइज़: {sizes}।',
    'ta-IN': '{name} {size} அளவில் எங்களிடம் இல்லை. கிடைக்கும் அளவுகள்: {sizes}.',
  },
  price_one: {
    'en-IN': 'The {name} in size {size} costs {price}.',
    'hi-IN': '{name} साइज़ {size} की कीमत {price} है।',
    'ta-IN': '{size} அளவு {name} விலை {price}.',
  },
  price_style: {
    'en-IN': 'The {name} costs {price}.',
    'hi-IN': '{name} की कीमत {price} है।',
    'ta-IN': '{name} விலை {price}.',
  },
  sizes_available: {
    'en-IN': 'The {name} is available in sizes: {sizes}.',
    'hi-IN': '{name} इन साइज़ में उपलब्ध है: {sizes}।',
    'ta-IN': '{name} இந்த அளவுகளில் கிடைக்கிறது: {sizes}.',
  },
  need_product: {
    'en-IN': 'Which item would you like? Please tell me the product and colour.',
    'hi-IN': 'आपको कौन-सा सामान चाहिए? कृपया प्रोडक्ट और रंग बताइए।',
    'ta-IN': 'உங்களுக்கு எந்தப் பொருள் வேண்டும்? தயவுசெய்து பொருளையும் நிறத்தையும் சொல்லுங்கள்.',
  },
  need_colour: {
    'en-IN': 'Which colour would you like? Options: {list}.',
    'hi-IN': 'आपको कौन-सा रंग चाहिए? विकल्प: {list}।',
    'ta-IN': 'உங்களுக்கு எந்த நிறம் வேண்டும்? விருப்பங்கள்: {list}.',
  },
  need_size: {
    'en-IN': 'Which size would you like for the {name}? In stock: {sizes}.',
    'hi-IN': '{name} के लिए आपको कौन-सा साइज़ चाहिए? स्टॉक में: {sizes}।',
    'ta-IN': '{name} உங்களுக்கு எந்த அளவில் வேண்டும்? இருப்பில்: {sizes}.',
  },
  added: {
    'en-IN': 'Added {qty} × {name} (size {size}) to your order. Current total: {subtotal}.',
    'hi-IN': 'आपके ऑर्डर में {qty} × {name} (साइज़ {size}) जोड़ दिया गया। अभी का कुल: {subtotal}।',
    'ta-IN': 'உங்கள் ஆர்டரில் {qty} × {name} ({size} அளவு) சேர்க்கப்பட்டது. தற்போதைய மொத்தம்: {subtotal}.',
  },
  insufficient: {
    'en-IN': 'Sorry, only {stock} of the {name} in size {size} are in stock.',
    'hi-IN': 'माफ़ कीजिए, {name} साइज़ {size} में सिर्फ़ {stock} पीस स्टॉक में हैं।',
    'ta-IN': 'மன்னிக்கவும், {name} {size} அளவில் {stock} மட்டுமே இருப்பில் உள்ளன.',
  },
  discount_requested_pct: {
    'en-IN': 'I have asked the shopkeeper for a {percent} discount. Please wait a moment for approval.',
    'hi-IN': 'मैंने दुकानदार से {percent} छूट के लिए पूछा है। कृपया मंज़ूरी के लिए थोड़ा इंतज़ार कीजिए।',
    'ta-IN': 'கடைக்காரரிடம் {percent} தள்ளுபடி கேட்டுள்ளேன். ஒப்புதலுக்கு சற்று காத்திருங்கள்.',
  },
  discount_requested: {
    'en-IN': 'I have asked the shopkeeper for a discount. Please wait a moment for approval.',
    'hi-IN': 'मैंने दुकानदार से छूट के लिए पूछा है। कृपया मंज़ूरी के लिए थोड़ा इंतज़ार कीजिए।',
    'ta-IN': 'கடைக்காரரிடம் தள்ளுபடி கேட்டுள்ளேன். ஒப்புதலுக்கு சற்று காத்திருங்கள்.',
  },
  discount_pending: {
    'en-IN': 'Your discount request is already with the shopkeeper. Please wait for their decision.',
    'hi-IN': 'आपका छूट का अनुरोध पहले से दुकानदार के पास है। कृपया उनके फ़ैसले का इंतज़ार कीजिए।',
    'ta-IN': 'உங்கள் தள்ளுபடி கோரிக்கை ஏற்கனவே கடைக்காரரிடம் உள்ளது. அவரது முடிவுக்காக காத்திருங்கள்.',
  },
  discount_need_items: {
    'en-IN': 'Please choose your items first, then I can ask the shopkeeper for a discount.',
    'hi-IN': 'पहले अपना सामान चुनिए, फिर मैं दुकानदार से छूट के लिए पूछ सकता हूँ।',
    'ta-IN': 'முதலில் உங்கள் பொருட்களைத் தேர்ந்தெடுங்கள், பிறகு கடைக்காரரிடம் தள்ளுபடி கேட்கிறேன்.',
  },
  discount_approved: {
    'en-IN': 'Good news! The shopkeeper approved a {percent} discount. Your new total is {total}.',
    'hi-IN': 'अच्छी ख़बर! दुकानदार ने {percent} छूट मंज़ूर कर दी है। आपका नया कुल {total} है।',
    'ta-IN': 'நல்ல செய்தி! கடைக்காரர் {percent} தள்ளுபடியை ஒப்புக்கொண்டார். உங்கள் புதிய மொத்தம் {total}.',
  },
  discount_rejected: {
    'en-IN': 'Sorry, the shopkeeper could not approve a discount this time. Your total remains {total}.',
    'hi-IN': 'माफ़ कीजिए, दुकानदार इस बार छूट मंज़ूर नहीं कर सके। आपका कुल {total} ही रहेगा।',
    'ta-IN': 'மன்னிக்கவும், இந்த முறை கடைக்காரரால் தள்ளுபடி தர இயலவில்லை. உங்கள் மொத்தம் {total} ஆகவே இருக்கும்.',
  },
  shop_discount_alert_pct: {
    'en-IN': 'The customer asked for a {percent} discount on {subtotal}. Please approve or reject it.',
    'hi-IN': 'ग्राहक ने {subtotal} पर {percent} छूट माँगी है। कृपया मंज़ूर या अस्वीकार कीजिए।',
    'ta-IN': 'வாடிக்கையாளர் {subtotal} மீது {percent} தள்ளுபடி கேட்டுள்ளார். ஒப்புக்கொள்ளுங்கள் அல்லது நிராகரியுங்கள்.',
  },
  shop_discount_alert: {
    'en-IN': 'The customer asked for a discount on {subtotal}. Please decide how much to offer.',
    'hi-IN': 'ग्राहक ने {subtotal} पर छूट माँगी है। कृपया तय कीजिए कि कितनी छूट देनी है।',
    'ta-IN': 'வாடிக்கையாளர் {subtotal} மீது தள்ளுபடி கேட்டுள்ளார். எவ்வளவு தள்ளுபடி தருவது என்று முடிவு செய்யுங்கள்.',
  },
  order_ready: {
    'en-IN': 'Your order is ready for review: {count} items, total {total}. Please check the details and tap Confirm.',
    'hi-IN': 'आपका ऑर्डर देखने के लिए तैयार है: {count} आइटम, कुल {total}। कृपया विवरण जाँचकर कन्फ़र्म दबाइए।',
    'ta-IN': 'உங்கள் ஆர்டர் சரிபார்க்கத் தயாராக உள்ளது: {count} பொருட்கள், மொத்தம் {total}. விவரங்களைச் சரிபார்த்து உறுதிசெய் பொத்தானை அழுத்துங்கள்.',
  },
  order_empty: {
    'en-IN': 'Your order is empty. Tell me what you would like to buy.',
    'hi-IN': 'आपका ऑर्डर अभी खाली है। बताइए आप क्या ख़रीदना चाहते हैं।',
    'ta-IN': 'உங்கள் ஆர்டர் காலியாக உள்ளது. நீங்கள் என்ன வாங்க விரும்புகிறீர்கள் என்று சொல்லுங்கள்.',
  },
  order_confirmed: {
    'en-IN': 'Order {orderNumber} is confirmed. Total {total}. Please pay at the counter.',
    'hi-IN': 'ऑर्डर {orderNumber} कन्फ़र्म हो गया है। कुल {total}। कृपया काउंटर पर भुगतान कीजिए।',
    'ta-IN': 'ஆர்டர் {orderNumber} உறுதிசெய்யப்பட்டது. மொத்தம் {total}. தயவுசெய்து கவுண்டரில் பணம் செலுத்துங்கள்.',
  },
  thanks: {
    'en-IN': "You're welcome! Is there anything else I can help you find?",
    'hi-IN': 'आपका स्वागत है! क्या मैं आपके लिए कुछ और ढूँढ सकता हूँ?',
    'ta-IN': 'மகிழ்ச்சி! வேறு ஏதாவது தேட நான் உதவட்டுமா?',
  },
  farewell: {
    'en-IN': 'Thank you for visiting {store}. Goodbye, and have a nice day!',
    'hi-IN': '{store} आने के लिए धन्यवाद। फिर मिलेंगे, आपका दिन शुभ हो!',
    'ta-IN': '{store} வந்ததற்கு நன்றி. மீண்டும் சந்திப்போம், இனிய நாள்!',
  },
  farewell_cart: {
    'en-IN': 'Thank you! Before you go: your order has {count} items, total {total}. It is not placed yet. Please review it and tap Confirm, or ask the shopkeeper for help.',
    'hi-IN': 'धन्यवाद! जाने से पहले: आपके ऑर्डर में {count} आइटम हैं, कुल {total}। ऑर्डर अभी दिया नहीं गया है। कृपया उसे जाँचकर कन्फ़र्म दबाइए, या दुकानदार से मदद लीजिए।',
    'ta-IN': 'நன்றி! புறப்படும் முன்: உங்கள் ஆர்டரில் {count} பொருட்கள் உள்ளன, மொத்தம் {total}. ஆர்டர் இன்னும் உறுதிசெய்யப்படவில்லை. சரிபார்த்து உறுதிசெய் பொத்தானை அழுத்துங்கள், அல்லது கடைக்காரரிடம் உதவி கேளுங்கள்.',
  },
  budget_found: {
    'en-IN': 'I found {count} {what} within your {budget} budget: {list}. {question}',
    'hi-IN': 'आपके {budget} के बजट में मुझे {count} {what} मिले: {list}। {question}',
    'ta-IN': 'உங்கள் {budget} பட்ஜெட்டில் {count} {what} கிடைத்தன: {list}. {question}',
  },
  budget_found_one: {
    'en-IN': 'I found one option within your {budget} budget: {item}. {question}',
    'hi-IN': 'आपके {budget} के बजट में एक विकल्प मिला: {item}। {question}',
    'ta-IN': 'உங்கள் {budget} பட்ஜெட்டில் ஒரு விருப்பம் கிடைத்தது: {item}. {question}',
  },
  budget_none_above: {
    'en-IN': 'Sorry, we have no {query} in stock within {budget}. The cheapest one is above your budget: {item}. Would you like it, or a different budget?',
    'hi-IN': 'माफ़ कीजिए, {budget} के अंदर हमारे पास स्टॉक में {query} नहीं है। सबसे सस्ता विकल्प आपके बजट से ऊपर है: {item}। क्या आप इसे लेंगे, या बजट बदलेंगे?',
    'ta-IN': 'மன்னிக்கவும், {budget}க்குள் எங்களிடம் {query} இருப்பில் இல்லை. மிகக் குறைந்த விலையுள்ளது உங்கள் பட்ஜெட்டை விட அதிகம்: {item}. அது வேண்டுமா, அல்லது வேறு பட்ஜெட்டா?',
  },
  budget_none: {
    'en-IN': 'Sorry, we have nothing in stock within {budget} right now.',
    'hi-IN': 'माफ़ कीजिए, अभी {budget} के अंदर हमारे पास स्टॉक में कुछ नहीं है।',
    'ta-IN': 'மன்னிக்கவும், இப்போது {budget}க்குள் எங்களிடம் எதுவும் இருப்பில் இல்லை.',
  },
  need_budget: {
    'en-IN': 'What is your maximum budget? For example, say "under 2,000 rupees".',
    'hi-IN': 'आपका अधिकतम बजट कितना है? उदाहरण के लिए कहिए, "2,000 रुपये से कम"।',
    'ta-IN': 'உங்கள் அதிகபட்ச பட்ஜெட் என்ன? உதாரணமாக, "2,000 ரூபாய்க்குள்" என்று சொல்லுங்கள்.',
  },
  q_colour_size: {
    'en-IN': 'Would you prefer {colours}? What size do you need?',
    'hi-IN': 'आपको {colours} में से कौन-सा रंग पसंद है? आपको कौन-सा साइज़ चाहिए?',
    'ta-IN': '{colours} – எந்த நிறம் வேண்டும்? உங்களுக்கு எந்த அளவு வேண்டும்?',
  },
  q_which_size: {
    'en-IN': 'Which one would you like, and what size do you need?',
    'hi-IN': 'आपको कौन-सा चाहिए, और किस साइज़ में?',
    'ta-IN': 'உங்களுக்கு எது வேண்டும், எந்த அளவில் வேண்டும்?',
  },
  q_size: {
    'en-IN': 'What size do you need?',
    'hi-IN': 'आपको कौन-सा साइज़ चाहिए?',
    'ta-IN': 'உங்களுக்கு எந்த அளவு வேண்டும்?',
  },
  q_which: {
    'en-IN': 'Which one would you like?',
    'hi-IN': 'आपको कौन-सा चाहिए?',
    'ta-IN': 'உங்களுக்கு எது வேண்டும்?',
  },
  q_colour: {
    'en-IN': 'Would you prefer {colours}?',
    'hi-IN': 'आपको {colours} में से कौन-सा रंग पसंद है?',
    'ta-IN': '{colours} – எந்த நிறம் வேண்டும்?',
  },
  /** Several sentences rendered separately in the reply language (see composed()). */
  composed: {
    'en-IN': '{text}',
    'hi-IN': '{text}',
    'ta-IN': '{text}',
  },
  no_match: {
    'en-IN': 'Sorry, we have no {query} in stock right now.',
    'hi-IN': 'माफ़ कीजिए, अभी हमारे पास स्टॉक में {query} नहीं है।',
    'ta-IN': 'மன்னிக்கவும், இப்போது எங்களிடம் {query} இருப்பில் இல்லை.',
  },
  alt_budget: {
    'en-IN': 'The closest one is above your {budget} budget: {item}.',
    'hi-IN': 'सबसे नज़दीकी विकल्प आपके {budget} के बजट से ऊपर है: {item}।',
    'ta-IN': 'மிக நெருக்கமானது உங்கள் {budget} பட்ஜெட்டை விட அதிகம்: {item}.',
  },
  alt_size: {
    'en-IN': 'Size {size} is not available; these are in stock in other sizes: {list}.',
    'hi-IN': 'साइज़ {size} उपलब्ध नहीं है; ये दूसरे साइज़ में स्टॉक में हैं: {list}।',
    'ta-IN': '{size} அளவு கிடைக்கவில்லை; இவை மற்ற அளவுகளில் இருப்பில் உள்ளன: {list}.',
  },
  alt_colour: {
    'en-IN': 'Not in {colour}, but in another colour: {list}.',
    'hi-IN': '{colour} नहीं, पर दूसरे रंग में: {list}।',
    'ta-IN': '{colour} நிறத்தில் இல்லை, ஆனால் வேறு நிறத்தில்: {list}.',
  },
  alt_material: {
    'en-IN': 'Not in {material}, but in another material: {list}.',
    'hi-IN': '{material} में नहीं, पर दूसरे मटीरियल में: {list}।',
    'ta-IN': '{material} இல் இல்லை, ஆனால் வேறு துணி வகையில்: {list}.',
  },
  material_unrecorded: {
    'en-IN': 'These match the rest of your request, but their material is not recorded, so I cannot confirm they are {material}: {list}. The shopkeeper can check for you.',
    'hi-IN': 'ये आपकी बाकी ज़रूरतों से मेल खाते हैं, पर इनका मटीरियल दर्ज नहीं है, इसलिए मैं पक्का नहीं कह सकता कि ये {material} के हैं: {list}। दुकानदार आपके लिए जाँच सकते हैं।',
    'ta-IN': 'இவை உங்கள் மற்ற தேவைகளுக்குப் பொருந்துகின்றன, ஆனால் இவற்றின் துணி வகை பதிவு செய்யப்படவில்லை, எனவே இவை {material} என்று உறுதிப்படுத்த முடியாது: {list}. கடைக்காரர் உங்களுக்காகச் சரிபார்க்கலாம்.',
  },
  alt_question: {
    'en-IN': 'Would you like one of these, or shall I look for something else?',
    'hi-IN': 'क्या आप इनमें से कोई लेंगे, या मैं कुछ और देखूँ?',
    'ta-IN': 'இவற்றில் ஒன்று வேண்டுமா, அல்லது வேறு ஏதாவது தேடட்டுமா?',
  },
  unclear_speech: {
    'en-IN': 'I\'m not sure I heard that correctly: "{heard}". I have not changed anything. Please say it again, or type it.',
    'hi-IN': 'मुझे यक़ीन नहीं कि मैंने सही सुना: "{heard}"। मैंने कुछ नहीं बदला है। कृपया फिर से बोलिए या लिखिए।',
    'ta-IN': 'நான் சரியாகக் கேட்டேனா என்று உறுதியாகத் தெரியவில்லை: "{heard}". நான் எதையும் மாற்றவில்லை. தயவுசெய்து மீண்டும் சொல்லுங்கள், அல்லது தட்டச்சு செய்யுங்கள்.',
  },
  recommend_one: {
    'en-IN': 'My top pick for you: {list}. {question}',
    'hi-IN': 'आपके लिए मेरी सबसे अच्छी पसंद: {list}। {question}',
    'ta-IN': 'உங்களுக்கான என் சிறந்த தேர்வு: {list}. {question}',
  },
  recommend_found: {
    'en-IN': 'My top {count} picks for you: {list}. {question}',
    'hi-IN': 'आपके लिए मेरे शीर्ष {count} सुझाव: {list}। {question}',
    'ta-IN': 'உங்களுக்கான என் முதல் {count} பரிந்துரைகள்: {list}. {question}',
  },
  recommend_none: {
    'en-IN': "Sorry, I can't recommend anything that fits: {why}. Closest real alternatives: {list}. {question}",
    'hi-IN': 'माफ़ कीजिए, आपकी ज़रूरत के हिसाब से कुछ नहीं मिला: {why}। सबसे नज़दीकी असली विकल्प: {list}। {question}',
    'ta-IN': 'மன்னிக்கவும், உங்கள் தேவைக்குப் பொருந்தும் எதுவும் இல்லை: {why}. நெருங்கிய உண்மையான விருப்பங்கள்: {list}. {question}',
  },
  recommend_nothing: {
    'en-IN': "Sorry, I can't recommend anything that fits: {why}.",
    'hi-IN': 'माफ़ कीजिए, आपकी ज़रूरत के हिसाब से कुछ नहीं मिला: {why}।',
    'ta-IN': 'மன்னிக்கவும், உங்கள் தேவைக்குப் பொருந்தும் எதுவும் இல்லை: {why}.',
  },
  recommend_need_info: {
    'en-IN': 'Happy to recommend something. What are you looking for, and what is your budget? You can also tell me a colour, a size, or the occasion (formal, casual, wedding, festive or winter).',
    'hi-IN': 'ज़रूर, मैं कुछ सुझाता हूँ। आपको क्या चाहिए और बजट कितना है? आप रंग, साइज़ या अवसर (फ़ॉर्मल, कैज़ुअल, शादी, त्योहार या सर्दी) भी बता सकते हैं।',
    'ta-IN': 'நிச்சயமாகப் பரிந்துரைக்கிறேன். உங்களுக்கு என்ன வேண்டும், பட்ஜெட் என்ன? நிறம், அளவு அல்லது சந்தர்ப்பம் (ஃபார்மல், கேஷுவல், திருமணம், பண்டிகை அல்லது குளிர்காலம்) என்றும் சொல்லலாம்.',
  },
  why_none_category: {
    'en-IN': 'we have no {category} in stock right now',
    'hi-IN': 'अभी हमारे पास {category} स्टॉक में नहीं हैं',
    'ta-IN': 'இப்போது எங்களிடம் {category} இருப்பில் இல்லை',
  },
  why_none_budget: {
    'en-IN': 'the lowest price for {category} in stock is {price}, above your {budget} budget',
    'hi-IN': 'स्टॉक में सबसे सस्ता {category} {price} का है, जो आपके {budget} के बजट से ऊपर है',
    'ta-IN': 'இருப்பில் உள்ள மலிவான {category} {price}, உங்கள் {budget} பட்ஜெட்டை விட அதிகம்',
  },
  why_none_use: {
    'en-IN': 'nothing in stock is suited to {use}',
    'hi-IN': 'स्टॉक में कुछ भी {use} के लिए उपयुक्त नहीं है',
    'ta-IN': 'இருப்பில் எதுவும் {use}க்குப் பொருந்தாது',
  },
  why_none_stock: {
    'en-IN': 'nothing is in stock right now',
    'hi-IN': 'अभी स्टॉक में कुछ नहीं है',
    'ta-IN': 'இப்போது இருப்பில் எதுவும் இல்லை',
  },
  why_none_colour: {
    'en-IN': 'nothing that fits your other requirements is in stock in {colour}',
    'hi-IN': 'आपकी बाकी ज़रूरतों वाला कुछ भी {colour} रंग में स्टॉक में नहीं है',
    'ta-IN': 'உங்கள் மற்ற தேவைகளுக்கு ஏற்றது எதுவும் {colour} நிறத்தில் இருப்பில் இல்லை',
  },
  why_none_size: {
    'en-IN': 'nothing that fits your other requirements is in stock in size {size}',
    'hi-IN': 'आपकी बाकी ज़रूरतों वाला कुछ भी साइज़ {size} में स्टॉक में नहीं है',
    'ta-IN': 'உங்கள் மற்ற தேவைகளுக்கு ஏற்றது எதுவும் {size} அளவில் இருப்பில் இல்லை',
  },
  why_none_material: {
    'en-IN': 'nothing that fits your other requirements is recorded as {material}',
    'hi-IN': 'आपकी बाकी ज़रूरतों वाला कुछ भी {material} के रूप में दर्ज नहीं है',
    'ta-IN': 'உங்கள் மற்ற தேவைகளுக்கு ஏற்றது எதுவும் {material} என பதிவு செய்யப்படவில்லை',
  },
  why_none_material_unknown: {
    'en-IN': 'the material of the matching items is not recorded, so I cannot confirm they are {material}',
    'hi-IN': 'मेल खाने वाले सामान का मटीरियल दर्ज नहीं है, इसलिए मैं पक्का नहीं कह सकता कि वे {material} के हैं',
    'ta-IN': 'பொருந்தும் பொருட்களின் துணி வகை பதிவு செய்யப்படவில்லை, எனவே அவை {material} என்று உறுதிப்படுத்த முடியாது',
  },
  why_none_all: {
    'en-IN': 'nothing in stock meets all of your requirements',
    'hi-IN': 'स्टॉक में कुछ भी आपकी सभी ज़रूरतें पूरी नहीं करता',
    'ta-IN': 'இருப்பில் உள்ள எதுவும் உங்கள் எல்லாத் தேவைகளையும் பூர்த்தி செய்யவில்லை',
  },
  why_material: {
    'en-IN': 'is {material}, as you asked',
    'hi-IN': '{material} का है, जैसा आपने कहा',
    'ta-IN': 'நீங்கள் கேட்டபடி {material}',
  },
  why_material_other: {
    'en-IN': 'is {material}, not {wanted}',
    'hi-IN': '{material} का है, {wanted} का नहीं',
    'ta-IN': '{material}, {wanted} அல்ல',
  },
  why_material_unknown: {
    'en-IN': 'material not recorded',
    'hi-IN': 'मटीरियल दर्ज नहीं है',
    'ta-IN': 'துணி வகை பதிவு செய்யப்படவில்லை',
  },
  why_category: {
    'en-IN': 'matches the {category} you asked for',
    'hi-IN': 'आपके माँगे {category} से मेल खाता है',
    'ta-IN': 'நீங்கள் கேட்ட {category} உடன் பொருந்துகிறது',
  },
  why_budget: {
    'en-IN': '{price} is within your {budget} budget',
    'hi-IN': '{price} आपके {budget} के बजट में है',
    'ta-IN': '{price} உங்கள் {budget} பட்ஜெட்டுக்குள் உள்ளது',
  },
  why_budget_over: {
    'en-IN': '{price} is above your {budget} budget',
    'hi-IN': '{price} आपके {budget} के बजट से ऊपर है',
    'ta-IN': '{price} உங்கள் {budget} பட்ஜெட்டை விட அதிகம்',
  },
  why_colour: {
    'en-IN': 'comes in your preferred colour, {colour}',
    'hi-IN': 'आपके पसंदीदा रंग, {colour}, में है',
    'ta-IN': 'உங்கள் விருப்ப நிறமான {colour} இல் உள்ளது',
  },
  why_colour_other: {
    'en-IN': 'is {colour}, not {wanted}',
    'hi-IN': '{colour} है, {wanted} नहीं',
    'ta-IN': '{colour}, {wanted} அல்ல',
  },
  why_size: {
    'en-IN': 'size {size} is in stock',
    'hi-IN': 'साइज़ {size} स्टॉक में है',
    'ta-IN': '{size} அளவு இருப்பில் உள்ளது',
  },
  why_size_other: {
    'en-IN': 'size {size} is not in stock (available: {sizes})',
    'hi-IN': 'साइज़ {size} स्टॉक में नहीं है (उपलब्ध: {sizes})',
    'ta-IN': '{size} அளவு இருப்பில் இல்லை (கிடைப்பவை: {sizes})',
  },
  why_stock: {
    'en-IN': '{n} in stock',
    'hi-IN': '{n} पीस स्टॉक में',
    'ta-IN': '{n} இருப்பில்',
  },
  why_use: {
    'en-IN': 'suits {use}',
    'hi-IN': '{use} के लिए उपयुक्त है',
    'ta-IN': '{use}க்குப் பொருந்தும்',
  },
  why_use_other: {
    'en-IN': 'is not typically for {use}',
    'hi-IN': 'आमतौर पर {use} के लिए नहीं होता',
    'ta-IN': 'பொதுவாக {use}க்கு ஏற்றதல்ல',
  },
  confirm_meaning: {
    'en-IN': 'I heard "{heard}". Did you mean {changes}? Say yes to confirm, or say it again.',
    'hi-IN': 'मैंने सुना: "{heard}"। क्या आपका मतलब {changes} था? पुष्टि के लिए "हाँ" कहिए, या फिर से बोलिए।',
    'ta-IN': 'நான் கேட்டது: "{heard}". நீங்கள் சொன்னது {changes} என்பதா? உறுதிசெய்ய "ஆம்" என்று சொல்லுங்கள், அல்லது மீண்டும் சொல்லுங்கள்.',
  },
  confirm_choice: {
    'en-IN': 'I heard "{heard}", but I am not sure what "{from}" means here. Did you mean {options}? Please say it again or type it.',
    'hi-IN': 'मैंने सुना: "{heard}", पर यहाँ "{from}" का मतलब साफ़ नहीं है। क्या आपका मतलब {options} था? कृपया फिर से बोलिए या लिखिए।',
    'ta-IN': 'நான் கேட்டது: "{heard}", ஆனால் இங்கே "{from}" என்பதன் பொருள் தெளிவாக இல்லை. நீங்கள் சொன்னது {options} என்பதா? மீண்டும் சொல்லுங்கள் அல்லது தட்டச்சு செய்யுங்கள்.',
  },
  confirm_cancelled: {
    'en-IN': 'Okay, I have not changed anything. Please tell me again what you would like.',
    'hi-IN': 'ठीक है, मैंने कुछ नहीं बदला। कृपया फिर से बताइए कि आपको क्या चाहिए।',
    'ta-IN': 'சரி, நான் எதையும் மாற்றவில்லை. உங்களுக்கு என்ன வேண்டும் என்று மீண்டும் சொல்லுங்கள்.',
  },
  understood_as: {
    'en-IN': '(I understood {changes}.)',
    'hi-IN': '(मैंने {changes} समझा।)',
    'ta-IN': '(நான் {changes} என்று புரிந்துகொண்டேன்.)',
  },
  need_product_for_size: {
    'en-IN': 'Which item would you like in size {size}?',
    'hi-IN': 'आपको साइज़ {size} में कौन-सा सामान चाहिए?',
    'ta-IN': '{size} அளவில் உங்களுக்கு எந்தப் பொருள் வேண்டும்?',
  },
  size_available_add: {
    'en-IN': 'Yes, the {name} is available in size {size}: {stock} in stock at {price}. Shall I add {qty} to your order?',
    'hi-IN': 'जी हाँ, {name} साइज़ {size} में उपलब्ध है: {stock} पीस स्टॉक में, कीमत {price}। क्या मैं {qty} आपके ऑर्डर में जोड़ दूँ?',
    'ta-IN': 'ஆம், {name} {size} அளவில் கிடைக்கிறது: {stock} இருப்பில், விலை {price}. உங்கள் ஆர்டரில் {qty} சேர்க்கட்டுமா?',
  },
  size_all: {
    'en-IN': 'Size {size} is available in: {available}. Which one would you like?',
    'hi-IN': 'साइज़ {size} इनमें उपलब्ध है: {available}। आपको कौन-सा चाहिए?',
    'ta-IN': '{size} அளவு இவற்றில் கிடைக்கிறது: {available}. உங்களுக்கு எது வேண்டும்?',
  },
  size_some: {
    'en-IN': 'Size {size} is available in: {available}. Not available in size {size}: {unavailable}. Which one would you like?',
    'hi-IN': 'साइज़ {size} इनमें उपलब्ध है: {available}। साइज़ {size} में उपलब्ध नहीं: {unavailable}। आपको कौन-सा चाहिए?',
    'ta-IN': '{size} அளவு இவற்றில் கிடைக்கிறது: {available}. {size} அளவில் கிடைக்காதவை: {unavailable}. உங்களுக்கு எது வேண்டும்?',
  },
  size_none: {
    'en-IN': 'Sorry, size {size} is not available in any of these {what}. What we have: {unavailable}.',
    'hi-IN': 'माफ़ कीजिए, इनमें से किसी भी {what} में साइज़ {size} उपलब्ध नहीं है। हमारे पास: {unavailable}।',
    'ta-IN': 'மன்னிக்கவும், இந்த {what} எதிலும் {size} அளவு இல்லை. எங்களிடம் உள்ளவை: {unavailable}.',
  },
  more_found: {
    'en-IN': 'Here are other {what} I have not shown you yet: {list}. {question}',
    'hi-IN': 'ये रहे दूसरे {what} जो मैंने अभी तक नहीं दिखाए: {list}। {question}',
    'ta-IN': 'நான் இதுவரை காட்டாத மற்ற {what}: {list}. {question}',
  },
  more_none_short: {
    'en-IN': 'There are no other {what} in stock besides the ones I already showed you.',
    'hi-IN': 'जो मैंने दिखाए उनके अलावा स्टॉक में और कोई {what} नहीं हैं।',
    'ta-IN': 'நான் ஏற்கனவே காட்டியவை தவிர வேறு {what} இருப்பில் இல்லை.',
  },
  more_none: {
    'en-IN': 'Sorry, there are no other {what} in stock besides the ones I already showed you. Would you like to look at a different product?',
    'hi-IN': 'माफ़ कीजिए, जो मैंने दिखाए उनके अलावा स्टॉक में और कोई {what} नहीं हैं। क्या आप कोई दूसरा प्रोडक्ट देखना चाहेंगे?',
    'ta-IN': 'மன்னிக்கவும், நான் ஏற்கனவே காட்டியவை தவிர வேறு {what} இருப்பில் இல்லை. வேறு பொருள் பார்க்க விரும்புகிறீர்களா?',
  },
  need_product_for_more: {
    'en-IN': 'Which product would you like to see options for?',
    'hi-IN': 'आप किस प्रोडक्ट के विकल्प देखना चाहेंगे?',
    'ta-IN': 'எந்தப் பொருளுக்கான விருப்பங்களைப் பார்க்க விரும்புகிறீர்கள்?',
  },
  escalated: {
    'en-IN': 'I have passed your question to the shopkeeper. They will reply to you here shortly.',
    'hi-IN': 'मैंने आपका सवाल दुकानदार तक पहुँचा दिया है। वे जल्द ही यहीं जवाब देंगे।',
    'ta-IN': 'உங்கள் கேள்வியை கடைக்காரரிடம் அனுப்பியுள்ளேன். அவர் விரைவில் இங்கே பதில் சொல்வார்.',
  },
  escalated_untranslated: {
    'en-IN': 'I could not translate that automatically, so I have shown it to the shopkeeper as you said it. They will reply shortly.',
    'hi-IN': 'मैं इसका अपने-आप अनुवाद नहीं कर सका, इसलिए मैंने इसे जैसा आपने कहा वैसा ही दुकानदार को दिखा दिया है। वे जल्द जवाब देंगे।',
    'ta-IN': 'இதை என்னால் தானாக மொழிபெயர்க்க முடியவில்லை, எனவே நீங்கள் சொன்னபடியே கடைக்காரரிடம் காட்டியுள்ளேன். அவர் விரைவில் பதில் சொல்வார்.',
  },
  not_understood: {
    'en-IN': "Sorry, I didn't understand that. You can ask about products, sizes, prices, stock or a discount.",
    'hi-IN': 'माफ़ कीजिए, मैं समझ नहीं पाया। आप प्रोडक्ट, साइज़, कीमत, स्टॉक या छूट के बारे में पूछ सकते हैं।',
    'ta-IN': 'மன்னிக்கவும், எனக்குப் புரியவில்லை. பொருட்கள், அளவுகள், விலை, இருப்பு அல்லது தள்ளுபடி பற்றிக் கேட்கலாம்.',
  },
  untranslatable: {
    'en-IN': "Sorry, I can't understand that phrase in demo mode. Please use one of the demo phrases, or type in English.",
    'hi-IN': 'माफ़ कीजिए, डेमो मोड में मैं यह वाक्य नहीं समझ सकता। कृपया कोई डेमो वाक्य बोलिए या अंग्रेज़ी में लिखिए।',
    'ta-IN': 'மன்னிக்கவும், டெமோ பயன்முறையில் இந்த வாக்கியத்தை என்னால் புரிந்துகொள்ள முடியவில்லை. டெமோ வாக்கியங்களில் ஒன்றைப் பயன்படுத்துங்கள், அல்லது ஆங்கிலத்தில் தட்டச்சு செய்யுங்கள்.',
  },
} satisfies Record<string, Partial<Record<LanguageCode, string>> & { 'en-IN': string }>;

/** Small localised vocabulary used inside template variables. */
export const VOCAB = {
  none: { 'en-IN': 'none', 'hi-IN': 'कोई नहीं', 'ta-IN': 'எதுவும் இல்லை' },
  use: {
    formal: { 'en-IN': 'formal occasions', 'hi-IN': 'फ़ॉर्मल मौक़ों', 'ta-IN': 'ஃபார்மல் நிகழ்வுகள்' },
    casual: { 'en-IN': 'casual wear', 'hi-IN': 'रोज़ाना पहनने', 'ta-IN': 'அன்றாட உடை' },
    wedding: { 'en-IN': 'weddings', 'hi-IN': 'शादियों', 'ta-IN': 'திருமணங்கள்' },
    festive: { 'en-IN': 'festive occasions', 'hi-IN': 'त्योहारों', 'ta-IN': 'பண்டிகைகள்' },
    winter: { 'en-IN': 'winter wear', 'hi-IN': 'सर्दियों', 'ta-IN': 'குளிர்கால உடை' },
  } as Record<string, Partial<Record<LanguageCode, string>>>,
  inStock: { 'en-IN': 'in stock', 'hi-IN': 'स्टॉक में', 'ta-IN': 'இருப்பில்' } as Partial<Record<LanguageCode, string>>,
  insteadOf: { 'en-IN': 'instead of', 'hi-IN': 'के बजाय', 'ta-IN': 'என்பதற்குப் பதிலாக' } as Partial<Record<LanguageCode, string>>,
  as: { 'en-IN': 'as', 'hi-IN': 'को', 'ta-IN': 'என்பதை' } as Partial<Record<LanguageCode, string>>,
  or: { 'en-IN': 'or', 'hi-IN': 'या', 'ta-IN': 'அல்லது' } as Partial<Record<LanguageCode, string>>,
  options: { 'en-IN': 'options', 'hi-IN': 'विकल्प', 'ta-IN': 'விருப்பங்கள்' } as Partial<Record<LanguageCode, string>>,
  items: { 'en-IN': 'items', 'hi-IN': 'सामान', 'ta-IN': 'பொருட்கள்' } as Partial<Record<LanguageCode, string>>,
  /** "{x}" is replaced with the size or the amount. */
  sizeLabel: { 'en-IN': 'size {x}', 'hi-IN': 'साइज़ {x}', 'ta-IN': '{x} அளவு' } as Partial<Record<LanguageCode, string>>,
  upTo: { 'en-IN': 'up to {x}', 'hi-IN': '{x} तक', 'ta-IN': '{x} வரை' } as Partial<Record<LanguageCode, string>>,
  /** Known materials (normalised keys). In English the owner's own wording is shown instead. */
  material: {
    cotton: { 'en-IN': 'cotton', 'hi-IN': 'कॉटन', 'ta-IN': 'பருத்தி' },
    silk: { 'en-IN': 'silk', 'hi-IN': 'सिल्क', 'ta-IN': 'பட்டு' },
    linen: { 'en-IN': 'linen', 'hi-IN': 'लिनन', 'ta-IN': 'லினன்' },
    wool: { 'en-IN': 'wool', 'hi-IN': 'ऊन', 'ta-IN': 'கம்பளி' },
    leather: { 'en-IN': 'leather', 'hi-IN': 'लेदर', 'ta-IN': 'லெதர்' },
    'faux leather': { 'en-IN': 'faux leather', 'hi-IN': 'नकली लेदर', 'ta-IN': 'செயற்கை லெதர்' },
    denim: { 'en-IN': 'denim', 'hi-IN': 'डेनिम', 'ta-IN': 'டெனிம்' },
    polyester: { 'en-IN': 'polyester', 'hi-IN': 'पॉलिएस्टर', 'ta-IN': 'பாலியஸ்டர்' },
    rayon: { 'en-IN': 'rayon', 'hi-IN': 'रेयॉन', 'ta-IN': 'ரேயான்' },
    georgette: { 'en-IN': 'georgette', 'hi-IN': 'जॉर्जेट', 'ta-IN': 'ஜார்ஜெட்' },
    chiffon: { 'en-IN': 'chiffon', 'hi-IN': 'शिफॉन', 'ta-IN': 'ஷிஃபான்' },
    velvet: { 'en-IN': 'velvet', 'hi-IN': 'वेलवेट', 'ta-IN': 'வெல்வெட்' },
    nylon: { 'en-IN': 'nylon', 'hi-IN': 'नायलॉन', 'ta-IN': 'நைலான்' },
    suede: { 'en-IN': 'suede', 'hi-IN': 'स्वेड', 'ta-IN': 'ஸ்வேட்' },
  } as Record<string, Partial<Record<LanguageCode, string>>>,
  category: {
    shirt: { 'en-IN': 'shirts', 'hi-IN': 'शर्ट', 'ta-IN': 'சட்டைகள்' },
    trousers: { 'en-IN': 'trousers', 'hi-IN': 'पैंट', 'ta-IN': 'பேன்ட்' },
    jeans: { 'en-IN': 'jeans', 'hi-IN': 'जींस', 'ta-IN': 'ஜீன்ஸ்' },
    kurta: { 'en-IN': 'kurtas', 'hi-IN': 'कुर्ते', 'ta-IN': 'குர்தாக்கள்' },
    kurti: { 'en-IN': 'kurtis', 'hi-IN': 'कुर्तियाँ', 'ta-IN': 'குர்திகள்' },
    saree: { 'en-IN': 'sarees', 'hi-IN': 'साड़ियाँ', 'ta-IN': 'புடவைகள்' },
    't-shirt': { 'en-IN': 'T-shirts', 'hi-IN': 'टी-शर्ट', 'ta-IN': 'டி-ஷர்ட்கள்' },
    jacket: { 'en-IN': 'jackets', 'hi-IN': 'जैकेट', 'ta-IN': 'ஜாக்கெட்கள்' },
  } as Record<string, Partial<Record<LanguageCode, string>>>,
  colour: {
    blue: { 'en-IN': 'blue', 'hi-IN': 'नीला', 'ta-IN': 'நீலம்' },
    white: { 'en-IN': 'white', 'hi-IN': 'सफ़ेद', 'ta-IN': 'வெள்ளை' },
    black: { 'en-IN': 'black', 'hi-IN': 'काला', 'ta-IN': 'கருப்பு' },
    maroon: { 'en-IN': 'maroon', 'hi-IN': 'मैरून', 'ta-IN': 'மெரூன்' },
    red: { 'en-IN': 'red', 'hi-IN': 'लाल', 'ta-IN': 'சிவப்பு' },
    green: { 'en-IN': 'green', 'hi-IN': 'हरा', 'ta-IN': 'பச்சை' },
    yellow: { 'en-IN': 'yellow', 'hi-IN': 'पीला', 'ta-IN': 'மஞ்சள்' },
    pink: { 'en-IN': 'pink', 'hi-IN': 'गुलाबी', 'ta-IN': 'இளஞ்சிவப்பு' },
    grey: { 'en-IN': 'grey', 'hi-IN': 'स्लेटी', 'ta-IN': 'சாம்பல்' },
    navy: { 'en-IN': 'navy', 'hi-IN': 'नेवी', 'ta-IN': 'நேவி' },
    brown: { 'en-IN': 'brown', 'hi-IN': 'भूरा', 'ta-IN': 'பழுப்பு' },
    tan: { 'en-IN': 'tan', 'hi-IN': 'टैन', 'ta-IN': 'டான்' },
  } as Record<string, Partial<Record<LanguageCode, string>>>,
};

export function hasTemplate(key: TemplateKey, lang: LanguageCode): boolean {
  return lang in TEMPLATES[key];
}

export function fillTemplate(key: TemplateKey, lang: LanguageCode, vars: Record<string, string | number>): string {
  const table = TEMPLATES[key] as Partial<Record<LanguageCode, string>> & { 'en-IN': string };
  const template = table[lang] ?? table['en-IN'];
  return template.replace(/\{(\w+)\}/g, (_, name: string) => (name in vars ? String(vars[name]) : `{${name}}`));
}

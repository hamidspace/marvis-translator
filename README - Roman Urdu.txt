=====================================================
  MARVIS TRANSLATOR  -  English + Roman Urdu
  Tencent Marvis app ko English / Roman Urdu mein chalayein
=====================================================

YEH KYA KARTA HAI
-----------------
- Marvis (marvis.qq.com) ka poora interface English ya Roman Urdu mein kar deta hai:
  buttons, menus, cards, settings, aur Marvis ke chat jawab bhi.
- Neeche daayein kone mein  EN | UR | 中  ka button aata hai:
    EN = English      UR = Roman Urdu      中 = asal Chinese
- Marvis ki koi file NAHI badalta. Har Marvis update ke baad bhi chalta hai.


ZAROORI CHEEZEIN
----------------
1. Windows 10/11
2. Marvis installed ho (official site: https://marvis.qq.com)
3. Node.js - zaroori nahi. Agar install nahi to tool Marvis ke andar wala Node.js khud use kar leta hai.
   (Masla ho to https://nodejs.org se LTS install kar lein.)


INSTALL KAISE KAREIN (2 minute)
-------------------------------
1. Yeh poora "Marvis-Translator" folder PC par kisi pakki jagah rakhein,
   maslan:  C:\Users\<naam>\Documents\Marvis-Translator
   (Downloads ya Temp mein na rakhein.)
2. Folder kholein aur  "Start Marvis (English).bat"  par double-click karein.
3. Agar Marvis pehle se khula hai to Windows ka UAC prompt aayega
   ("Do you want to allow this app to make changes?")  ->  YES dabayein.
   (Marvis admin rights ke saath chalta hai, is liye use restart karne ke liye ijazat chahiye.)
4. 10-20 second mein Marvis English mein khul jayega.
5. Kaali window ko BAND NA KAREIN - minimize kar dein.


ROZ KA ISTEMAL
--------------
- Har dafa PC restart ke baad  "Start Marvis (English).bat"  chalayein.
- Khud chalane ke liye: Win + R  ->  shell:startup  ->  wahan .bat ka shortcut daal dein.


SETTINGS  (config.json - Notepad se khol kar badlein)
-----------------------------------------------------
  "onlineFallback": true    -> jo lafz dictionary mein nahi, woh Google Translate se aata hai
  "translateChat":  true    -> Marvis ke chat jawab bhi translate honge
  "marvisExe": ""           -> khaali chhorein; Marvis kisi aur jagah install ho to Marvis.exe ka poora path likhein

  PRIVACY:  "translateChat": true  ka matlab hai ke aap ki chat ka text Google Translate ko jata hai.
            Agar yeh nahi chahiye to  false  kar dein (buttons/menus phir bhi translate honge).


MASLE AUR HAL
-------------
- "Node.js nahi mila"          -> https://nodejs.org se Node.js LTS install karein.
- "Marvis.exe not found"       -> config.json mein "marvisExe" mein Marvis.exe ka path likhein.
- Marvis Chinese mein hi hai    -> kaali window band karke .bat dobara chalayein.
- Marvis loading screen par atak gaya -> .bat dobara chalayein (yeh Marvis ko poori tarah restart karta hai).
- Koi translation ghalat hai    -> dict.json mein theek karein. Format:
                                    "Chinese": ["English", "Roman Urdu"]


HIFAZAT KE MASHWARE
-------------------
- Marvis Tencent (China) ka app hai. Efficiency mode mein chat aur files unke servers par jati hain.
- Marvis mein kabhi passwords, API keys, hosting logins, bank details ya client ka data na daalein.
- Knowledge Base ke liye poore PC ki ijazat na dein - sirf ek folder ki (Settings > Authorization settings).


FILES
-----
  Start Marvis (English).bat   - yahi chalana hai
  launcher.js                  - Marvis ko kholta hai aur translator lagata hai
  inject.js                    - Marvis ki screen ka text badalta hai
  dict.json                    - Chinese -> English -> Roman Urdu dictionary
  config.json                  - settings
  (cache.json, cache.ur.json, unknown.json chalne par khud ban jati hain)

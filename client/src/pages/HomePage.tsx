import { lazy, Suspense } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, ArrowUpRight, Clock3, Compass, FileCheck2, MessageCircleQuestion, ShieldCheck, Sparkles } from 'lucide-react';
const CampusScene=lazy(()=>import('../components/CampusScene'));
import { Button } from '../components/ui';
const intro={hidden:{},visible:{transition:{staggerChildren:.085,delayChildren:.06}}};
const reveal={hidden:{opacity:0,y:15},visible:{opacity:1,y:0,transition:{duration:.52,ease:[.22,1,.36,1] as const}}};
export default function HomePage(){return <main>
 <section className="hero-section page-width">
  <motion.div className="hero-copy" initial="hidden" animate="visible" variants={intro}>
   <motion.div className="welcome-line" variants={reveal}><span className="welcome-line-mark"><Sparkles size={13}/></span> A clearer way through campus support</motion.div>
   <motion.h1 variants={reveal}>When you’re not sure<br/>where to start, <em>start here.</em></motion.h1>
   <motion.p className="hero-description" variants={reveal}>Tell us what’s going on. CampusCare helps you find the right university team, understand what to do next, and keep track of your request.</motion.p>
   <motion.div className="hero-actions" variants={reveal}><Button size="lg" asChild><Link to="/student/new">Find the right support <ArrowRight size={17}/></Link></Button><Link to="/student/cases" className="secondary-action">Track an existing request <ArrowUpRight size={15}/></Link></motion.div>
   <motion.div className="trust-line" variants={reveal}><ShieldCheck size={16}/> You review everything before it’s shared <span className="trust-divider"/> <Clock3 size={15}/> About 2 minutes to get started</motion.div>
  </motion.div>
  <motion.div className="hero-visual-wrap" initial={{opacity:0,scale:.97,y:10}} animate={{opacity:1,scale:1,y:0,transition:{duration:.72,delay:.22,ease:[.22,1,.36,1]}}}>
   <div className="hero-orbit-bg"/><Suspense fallback={<div className="campus-scene scene-loading"/>}><CampusScene/></Suspense>
   <div className="orbit-caption"><span>01</span><span>From question to the right door</span><span className="caption-rule"/></div>
   <div className="floating-route-card"><div className="route-card-top"><span className="route-status"><i/> Route found</span><span className="route-card-spark"><Sparkles size={13}/></span></div><strong>Scholarship support</strong><p>Your request is ready for the right team.</p><div className="route-card-footer"><div className="avatar-stack"><span>S</span><span>✓</span></div><span>Student Services · Verified</span></div></div>
   <div className="visual-index">CAMPUSCARE <span>STUDENT NAVIGATOR</span></div>
  </motion.div>
 </section>
 <section className="journey-section page-width"><div className="section-heading"><div><div className="eyebrow"><Compass size={14}/> YOUR NEXT STEPS</div><h2>Less getting bounced around.<br/><em>More moving forward.</em></h2></div><p>CampusCare connects your question to the verified information and people who can help.</p></div>
  <div className="journey-grid">
   {[{n:'01',icon:MessageCircleQuestion,title:'Tell us what’s happening',text:'Start with the details you know. No forms to decode and no department guesswork.'},{n:'02',icon:Sparkles,title:'Get a thoughtful route',text:'AI helps understand your request. You review the summary before it goes anywhere.'},{n:'03',icon:FileCheck2,title:'Keep your request in view',text:'Follow the status, share more information, and see which team owns the next step.'}].map((item,i)=><motion.article key={item.n} className="journey-card" initial={{opacity:0,y:20}} whileInView={{opacity:1,y:0}} viewport={{once:true,amount:.25}} transition={{delay:i*.08,duration:.45}}><span className="journey-number">{item.n}</span><span className="journey-icon"><item.icon size={19}/></span><h3>{item.title}</h3><p>{item.text}</p></motion.article>)}
  </div>
 </section>
 <section className="privacy-strip page-width"><div className="privacy-symbol"><ShieldCheck size={22}/></div><div><strong>You’re in control of what gets shared.</strong><span>Check your recommended team and edit the summary before you submit.</span></div><Link to="/student/new" className="text-link">Start a request <ArrowRight size={15}/></Link></section>
 <section className="bottom-cta page-width"><div className="cta-scribble">✳</div><div><div className="eyebrow">ONE GOOD NEXT STEP</div><h2>Let’s find your way forward.</h2></div><Button variant="light" size="lg" asChild><Link to="/student/new">Get started <ArrowRight size={17}/></Link></Button></section>
 </main>}

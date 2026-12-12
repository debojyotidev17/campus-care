import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { ArrowRight, GraduationCap, Menu, ShieldCheck, X } from 'lucide-react';
import { useLayoutEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import HomePage from './pages/HomePage';
import RequestPage from './pages/RequestPage';
import TrackPage from './pages/TrackPage';
import StaffPage from './pages/StaffPage';
import CasePage from './pages/CasePage';
import './styles.css';
// Mounted with the incoming route, after the outgoing page finishes its exit.
function RouteScrollReset(){
 useLayoutEffect(()=>{window.scrollTo({top:0,left:0,behavior:'instant'});},[]);
 return null;
}
function Shell(){
 const [mobileOpen,setMobileOpen]=useState(false);
 const location=useLocation();
 return <MotionConfig reducedMotion="user"><div className="app-shell">
  <header className="site-header"><Link to="/" className="brand" onClick={()=>setMobileOpen(false)}><span className="brand-mark"><GraduationCap size={19}/></span><span>campus<span className="brand-care">care</span></span></Link>
   <nav className={`main-nav ${mobileOpen?'nav-open':''}`} aria-label="Main navigation">{[{to:'/request',label:'Find support'},{to:'/track',label:'Track a request'},{to:'/staff',label:'Staff workspace'}].map(item=><NavLink key={item.to} to={item.to} onClick={()=>setMobileOpen(false)}>{({isActive})=><><span className="nav-label">{item.label}</span>{isActive&&<motion.span layoutId="nav-active-pill" className="nav-active-pill" transition={{type:'spring',stiffness:460,damping:36}}/>}</>}</NavLink>)}</nav>
   <div className="header-right"><span className="campus-chip"><span className="pulse-dot"/> Northstar University</span><button className="menu-toggle" onClick={()=>setMobileOpen(!mobileOpen)} aria-label={mobileOpen?'Close menu':'Open menu'}>{mobileOpen?<X/>:<Menu/>}</button></div>
  </header>
  <AnimatePresence mode="wait"><motion.div className="route-transition" key={`${location.pathname}${location.search}`} initial={{opacity:0,y:10}} animate={{opacity:1,y:0,transition:{duration:.32,ease:[.22,1,.36,1]}}} exit={{opacity:0,y:-4,transition:{duration:.14,ease:'easeIn'}}}><RouteScrollReset/><Routes location={location}>
    <Route path="/" element={<HomePage/>}/><Route path="/request" element={<RequestPage/>}/><Route path="/track" element={<TrackPage/>}/><Route path="/staff" element={<StaffPage/>}/><Route path="/staff/cases/:id" element={<CasePage/>}/><Route path="*" element={<main className="page"><h1>We can’t find that page.</h1><Link to="/" className="text-link">Go to CampusCare <ArrowRight size={16}/></Link></main>}/>
  </Routes></motion.div></AnimatePresence>
  <footer className="site-footer"><div className="footer-brand"><span className="brand-mark"><GraduationCap size={17}/></span> CampusCare</div><span>Student support, made easier.</span><span className="footer-safe"><ShieldCheck size={15}/> Your request stays in your control</span></footer>
 </div></MotionConfig>
}
export default function App(){return <BrowserRouter><Shell/></BrowserRouter>}

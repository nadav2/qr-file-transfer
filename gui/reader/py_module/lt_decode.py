import base64
import json
import math
from fountain_codes import LtDecoder, block_from_bytes


def decode_qr_stream(progress_callback=None):
    """
    Create a decoder for QR code stream using custom fountain codes
    """
    decoder = LtDecoder()
    
    def process_qr_data(qr_data_str):
        try:
            # Decode base64 data like in original implementation
            bytes_data = base64.b64decode(qr_data_str)
            
            # Convert to block and consume
            block = block_from_bytes(bytes_data)
            decoder.consume_block(block)
            
            # Calculate progress like in original server implementation
            num_block = decoder.block_graph.num_blocks
            eliminated = len(decoder.block_graph.eliminated)
            
            if num_block > 0:
                progress_val = math.log(eliminated + 1, num_block + 1)
            else:
                progress_val = 0.0
            
            # Report progress
            if progress_callback:
                progress_callback({
                    "progress": progress_val,
                    "done": decoder.is_done(),
                    "blocks_received": eliminated,
                    "total_blocks": num_block
                })
            
            return decoder.is_done()
            
        except Exception as e:
            print(f"Error processing QR data: {e}")
            return False
    
    def get_file_data():
        if decoder.is_done():
            file_bytes = decoder.bytes_dump()
            
            if file_bytes:
                # Remove padding from the end
                file_bytes = file_bytes.rstrip(b'\x00')
                
                # Parse filename like in original implementation
                splitter = b"@@"
                file_name_i = file_bytes.find(splitter)
                if file_name_i >= 0:
                    file_name = file_bytes[:file_name_i].decode("utf-8")
                    file_data_bytes = file_bytes[file_name_i + len(splitter):]
                    return file_name, file_data_bytes
        
        return None, None
    
    def get_progress():
        if decoder.is_done():
            return 1.0
        
        num_block = decoder.block_graph.num_blocks
        eliminated = len(decoder.block_graph.eliminated)
        
        if num_block > 0:
            return math.log(eliminated + 1, num_block + 1)
        return 0.0
    
    # Add methods to decoder object
    decoder.get_file_data = get_file_data
    decoder.get_progress = get_progress
    
    return decoder, process_qr_data


def post_progress_message(progress_data, progress_id):
    """Helper to post progress messages"""
    try:
        msg = {
            "type": "progress", 
            "chunk": progress_data,
            "progress_id": progress_id
        }
        post_message(json.dumps(msg))
    except NameError:
        # post_message not available, skip progress reporting
        pass
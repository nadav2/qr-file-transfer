import base64
import io
import json
from fountain_codes import encoder


def encode_file_for_qr(file_name, file_data, block_size, progress_callback=None):
    """
    Encode file data for QR code transmission using custom fountain codes
    """
    # Add filename prefix like in the original implementation
    file_name_wrapper = file_name.encode("utf-8") + b"@@"
    full_data = file_name_wrapper + file_data
    
    # Create file-like object for fountain encoder
    f = io.BytesIO(full_data)
    
    # Use custom fountain code encoder
    fountain_encoder = encoder(f, block_size)
    
    result = []
    block_count = 0
    
    for block in fountain_encoder:
        # Encode block to base64 like in original implementation
        encoded = base64.b64encode(block).decode("utf-8")
        result.append(encoded)
        block_count += 1
        
        if progress_callback:
            progress_callback({
                "idx": block_count,
                "n": None,  # Unknown total for fountain codes
                "block": encoded
            })
        
        # Limit number of blocks for demo (in real usage, this would be dynamic)
        # Generate enough blocks for reliable reconstruction (typically 1.1-1.5x source blocks)
        estimated_source_blocks = (len(full_data) + block_size - 1) // block_size
        target_blocks = max(int(estimated_source_blocks * 1.3), 50)  # 30% overhead minimum
        
        if block_count >= target_blocks:
            break
    
    return result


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